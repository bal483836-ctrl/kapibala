# UploadIdeaModal 修改计划

## 需要修改的部分

### Script 部分（在表单字段区域添加）
- 新增 `appMode` ref: `'EXTERNAL' | 'CONTAINER'`，默认 `'EXTERNAL'`
- 新增 `externalUrl` ref（替代现有 `embedUrl` 的用途，或复用 embedUrl）
- 新增 `codeArchiveUrl` ref（代码包上传后的 URL）
- 新增 `codeArchiveUploading` ref
- 新增 `entryFile` ref（入口文件）
- 新增 `runtimeVersion` ref
- 新增 `containerPort` ref (默认 7860)
- 新增 `containerMemory` ref (默认 512)
- 新增 `containerCpu` ref (默认 1)
- 新增 `containerEnv` ref: Array<{key, value}>
- 新增 `uploadCodeArchive(file)` 函数：上传 zip 包，设置 codeArchiveUrl

### Submit 函数修改
在 `IdeaApi.create(...)` 调用中增加新字段：
- appMode
- externalUrl (= embedUrl 或独立字段)
- codeArchiveUrl
- codeSize: totalUploadSize
- entryFile
- runtimeVersion
- containerPort
- containerMemory
- containerCpu
- containerEnv

### Template 步骤3修改
在"项目文件"上传区域之后、"下载设置"之前，增加：
1. **运行模式选择**：两个卡片（外部链接 / 容器化运行）
2. **外部链接模式**：显示 URL 输入框（复用现有 embedUrl 输入）
3. **容器化模式**：显示代码包上传 + 运行配置（入口文件、运行时版本、端口、内存、CPU、环境变量）
4. 两种模式都需要上传代码（已有的文件上传区域保留）

### 现有 embedUrl 输入框
- 改为根据 appMode 显示：
  - EXTERNAL 模式：显示 URL 输入
  - CONTAINER 模式：显示容器配置面板
