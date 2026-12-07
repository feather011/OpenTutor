"""Public-source URL and address policy.

This layer is deliberately not injectable. Transport tests may replace the
byte connection below it, but every request still passes these checks.
"""

from __future__ import annotations

import asyncio
import ipaddress
import re
import socket
from dataclasses import dataclass
from urllib.parse import parse_qsl, quote, urlsplit, urlunsplit

from app.core.errors import InvalidInput

__all__ = [
    "ParsedPublicUrl",
    "PublicFetchFailure",
    "is_public_address",
    "parse_public_url",
    "resolve_public_addresses",
    "validate_candidate_link",
]

_CREDENTIAL_QUERY_KEYS = {
    "access_token",
    "api_key",
    "apikey",
    "auth",
    "authorization",
    "key",
    "password",
    "passwd",
    "sig",
    "signature",
    "token",
}


class PublicFetchFailure(InvalidInput):
    """A candidate URL could not be safely fetched or imported."""

    def __init__(self, reason: str, message: str) -> None:
        super().__init__(message, details={"reason": reason})
        self.reason = reason


@dataclass(frozen=True)
class ParsedPublicUrl:
    url: str
    scheme: str
    host: str
    port: int
    target: str
    host_header: str
    literal_ip: ipaddress.IPv4Address | ipaddress.IPv6Address | None


def parse_public_url(value: str) -> ParsedPublicUrl:
    raw = value.strip()
    if not raw or len(raw) > 2048 or any(ord(char) < 0x20 or ord(char) == 0x7F for char in raw):
        raise PublicFetchFailure("invalid_url", "来源链接格式不合法")
    try:
        parts = urlsplit(raw)
        port = parts.port
    except ValueError:
        raise PublicFetchFailure("invalid_url", "来源链接格式不合法") from None
    if parts.scheme.lower() not in {"http", "https"} or not parts.hostname:
        raise PublicFetchFailure("invalid_url", "来源链接必须使用 HTTP 或 HTTPS")
    if parts.username is not None or parts.password is not None:
        raise PublicFetchFailure("invalid_url", "来源链接不能包含账号或密码")
    if any(
        key.casefold() in _CREDENTIAL_QUERY_KEYS or key.casefold().startswith(("x-amz-", "x-goog-"))
        for key, _ in parse_qsl(parts.query, keep_blank_values=True)
    ):
        raise PublicFetchFailure("invalid_url", "来源链接不能包含访问令牌或签名参数")
    scheme = parts.scheme.lower()
    port = port or (443 if scheme == "https" else 80)
    if port not in {80, 443}:
        raise PublicFetchFailure("invalid_url", "来源链接端口不受支持")

    raw_host = parts.hostname.rstrip(".")
    if "%" in raw_host:
        raise PublicFetchFailure("invalid_url", "来源链接不能包含带范围的 IP 地址")
    try:
        literal_ip = ipaddress.ip_address(raw_host)
        host = literal_ip.compressed
    except ValueError:
        try:
            host = raw_host.encode("idna").decode("ascii").lower()
        except UnicodeError:
            raise PublicFetchFailure("invalid_url", "来源域名格式不合法") from None
        labels = host.split(".")
        if (
            len(host) > 253
            or not host
            or any(
                not re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", label) for label in labels
            )
        ):
            raise PublicFetchFailure("invalid_url", "来源域名格式不合法") from None
        literal_ip = None
    if literal_ip is not None and not is_public_address(literal_ip):
        raise PublicFetchFailure("private_address", "来源链接必须指向公网地址")

    default_port = 443 if scheme == "https" else 80
    host_header = f"[{host}]" if ":" in host else host
    if port != default_port:
        host_header = f"{host_header}:{port}"
    path = quote(parts.path or "/", safe="/%:@!$&'()*+,;=-._~")
    query = quote(parts.query, safe="/?@!$&'()*+,;=:-._~%")
    target = path
    if parts.query:
        target = f"{target}?{query}"
    return ParsedPublicUrl(raw, scheme, host, port, target, host_header, literal_ip)


def validate_candidate_link(value: str) -> str:
    """Normalize an external link without fetching it."""
    parsed = parse_public_url(value)
    parts = urlsplit(parsed.url)
    host = f"[{parsed.host}]" if ":" in parsed.host else parsed.host
    default_port = 443 if parsed.scheme == "https" else 80
    netloc = host if parsed.port == default_port else f"{host}:{parsed.port}"
    path = quote(parts.path or "/", safe="/%:@!$&'()*+,;=-._~")
    query = quote(parts.query, safe="/?@!$&'()*+,;=:-._~%")
    return urlunsplit((parsed.scheme, netloc, path, query, ""))


def is_public_address(ip: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        return False
    return ip.is_global and not (
        ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_multicast or ip.is_reserved
    )


async def resolve_public_addresses(
    parsed: ParsedPublicUrl,
) -> list[ipaddress.IPv4Address | ipaddress.IPv6Address]:
    if parsed.literal_ip is not None:
        addresses = [parsed.literal_ip]
    else:
        try:
            infos = await asyncio.get_running_loop().getaddrinfo(
                parsed.host, parsed.port, type=socket.SOCK_STREAM
            )
        except (TimeoutError, OSError):
            raise PublicFetchFailure("dns_failed", "无法解析来源域名") from None
        addresses = []
        for info in infos:
            host_value = info[4][0]
            if not isinstance(host_value, str):
                continue
            try:
                address = ipaddress.ip_address(host_value.split("%", 1)[0])
            except ValueError:
                continue
            if address not in addresses:
                addresses.append(address)
    if not addresses or any(not is_public_address(address) for address in addresses):
        raise PublicFetchFailure("private_address", "来源域名解析到非公网地址，已拒绝读取")
    return addresses
