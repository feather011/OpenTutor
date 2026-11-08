# `src/api/runtime/` — Agent Runtime 适配层

这是前端**唯一**允许知道 AgentScope 存在的地方。

## 职责

- 封装 AgentScope 的 REST / SSE 调用细节（路径、请求头、鉴权、流式协议）。
- 把 Runtime 的数据结构翻译成前端可用的类型。
- 对上层暴露与 Runtime 实现无关的接口（函数或领域无关的 DTO）。

## 约束

- 只被 `src/hooks/` 或 `src/api/` 内部的编排层引用；业务组件不得直接 import。
- 不在此目录写任何学习业务规则（学习项目、掌握度、评估逻辑等都不属于 Runtime）。
- 不在此目录持有权威业务状态：Runtime 是执行与推理的载体，不是学习产品状态的权威来源。
- 一旦引入 `@agentscope-ai/agentscope` 这类 npm 包，只能出现在本目录。

本轮尚未实现任何 Runtime 调用。
