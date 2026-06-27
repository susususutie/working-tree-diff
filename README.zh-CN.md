[English](README.md) | [中文](README.zh-CN.md)

# Working Tree Diff

将当前工作区改动与任意 Git 引用（分支、标签、提交哈希）进行对比的 VS Code 插件。
结果在 SCM 面板的 `Working Tree Diff` 视图中展示，点击文件即可在内置 diff 编辑器中查看具体改动。

## 功能

- 命令：`Working Tree Diff: Compare with Ref`
- 选择本地或远程分支，或直接输入任意引用/提交 ID
- 视图标题栏提供对比、刷新、树/列表切换按钮
- 使用复选框标记已查看文件，不改变 Git 状态
- 支持扁平列表和目录树两种显示模式
- 支持状态标记：`M`（修改）、`A`（新增）、`D`（删除）、`??`（未跟踪）
- 使用 VS Code 原生 diff 编辑器查看文件对比

本插件专注于工作树与引用的差异对比，不包含历史记录、blame、PR、暂存或图谱等 GitLens 风格功能。

## 使用步骤

1. 在 SCM 面板 `Working Tree Diff` 视图的标题栏中，点击对比图标按钮，或通过命令面板运行 `Working Tree Diff: Compare with Ref`
2. 选择或输入要对比的引用（分支名、标签名或提交哈希）
3. 在生成的差异文件列表中点击文件，查看对比
