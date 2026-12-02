# Proposal: 导师对话滚动定位与账号级模型切换

## Why

进入已有导师会话时，消息容器从最顶部开始显示，用户每次都要手动滚到最新一条；流式回答也不会
跟随。另一个日常缺口是：切换 Provider/Model 必须离开对话页去设置页，打断阅读。

两者都是围绕现有 Mentor Session / 凭据 API 的体验修正，不需要新的数据模型。

## What Changes

- 消息容器在首次加载、切换会话时定位到底部；工具卡片与长文本渲染完成后仍保持正确位置。
- 用户停留在底部时跟随流式内容；主动向上阅读时不强制拉回。
- 新增「加载更早消息」：复用 `GET .../messages?before=`，追加时保持原阅读位置。
- 对话标题栏增加账号级模型入口：展示当前 active 凭据的 name/provider/model，多条凭据可切换。
- 切换复用 `GET /api/mentor/credentials` 与 `POST /api/mentor/credentials/{id}/activate`；
  失败保留原状态并提示；不中断进行中的运行。

## Impact

- 前端：`MentorWorkspacePage` 与其测试、E2E。
- 后端：无改动。
- 明确不做：整体 UI 重设计、Markdown 渲染、动画、响应式重构。
