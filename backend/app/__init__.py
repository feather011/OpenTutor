"""OpenTutor 业务后端。

这一层只承载 OpenTutor 自己的 Learning Domain 业务。它不依赖、也不导入 AgentScope：
Agent Runtime 将来会以子应用的形式挂载到根应用上，但业务逻辑不依赖它。
"""

__all__ = ["__version__"]

__version__ = "0.1.0"
