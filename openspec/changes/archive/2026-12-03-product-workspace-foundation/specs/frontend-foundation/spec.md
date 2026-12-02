# Spec Delta

## REMOVED Requirements

### Requirement: Migrated assets preserve upstream behaviour

**Reason**: 该要求包含一条"业务页面延后（只路由外壳、首页与 404）"的场景，与本次建立完整产品页面的范围直接冲突；保留它会让主 spec 描述一个不再成立的产品状态。

**Migration**: 由同一能力下的「Migrated assets are reused by product pages」替换：仍然要求迁移资产保持上游行为且只包含通用构件，同时明确产品页面必须组合使用这些构件，而不是重新实现基础组件。

## ADDED Requirements

### Requirement: Migrated assets are reused by product pages

Assets migrated from the AgentScope example frontend SHALL remain generic, reusable building blocks
that OpenTutor product pages compose, and SHALL NOT carry that application's business code.

#### Scenario: Generic component set is reused
- **WHEN** the migrated component set is compared with the upstream source
- **THEN** every generic UI component is present
- **AND** no example-application business screen, upload workflow, session client or
  runtime-specific module is included

#### Scenario: Product pages are built on the migrated set
- **WHEN** an OpenTutor product page is inspected
- **THEN** it composes the migrated generic components instead of re-implementing primitives
- **AND** it imports no AgentScope runtime module
