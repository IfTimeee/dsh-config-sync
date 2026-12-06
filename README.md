# 配置同步（WebDAV）

在多个 DSH 设备之间**手动**推送、拉取 profile 配置。传输走你自己的 WebDAV，不需要中继服务。

## 同步什么

| 单元 | 真实来源 | 应用方式 |
|---|---|---|
| 模型提供商、接管开关、预设注册表 | profile patch 里各配置行（默认 `llm-pi-ai`、`dsh-llm-openai-completions`、`agent-preset-registry`，可扩充） | `configEditor` 写回 profile patch，HMR 生效 |
| 插件清单 | `pluginManager` 的已安装非官方 bundle | 按 `name@version` 安装、按需启停 |
| 本地路径插件的内容 | profile `package.json` 里 `link:` / `file:` 依赖 | 默认**不**上传；每次推送单独勾选后才打包上传 |
| Agent 预设 | 预设是 bundle patch 里的 `@deepseek-ai/dsh-agent-preset` 行 | 随声明它的 bundle 一起同步 |
| API 密钥（可选） | `$DSH_HOME/.credentials.yaml` 的 `refs` | 加密上传，二次确认后 `credentials.set` 写入 |

**不同步**：会话、附件、投影缓存、日志、workspace 路径、`node_modules`、窗口状态、OAuth/设备授权记录。

## 首次配置

1. 在 `$DSH_HOME/.credentials.yaml` 的 `refs` 下写入两个引用（不要让口令经过对话或工具参数）：

```yaml
refs:
  DSH_SYNC_WEBDAV_PASSWORD: 你的 WebDAV 应用密码
  DSH_SYNC_PASSPHRASE: 至少 8 位的同步口令（加密密钥文件用）
```

2. 让插件知道你用哪个账号：

```
config_sync_configure({ baseUrl: "https://dav.example.com/dav", username: "you" })
```

3. `config_sync_status` 确认口令、远端和本地清单都被读到。

## 安装

从 GitHub 取一份，然后在 **Plugins → Add plugin** 里选该目录（或让 agent 用 `plugin_manager install_bundle` 传绝对路径）：

```sh
git clone https://github.com/IfTimeee/dsh-config-sync.git
```

也可以 `pnpm pack` 打出 `local-dsh-config-sync-0.3.0.tgz` 再安装（适合拷到没有 git 的设备）。装好后配置行 `dsh-config-sync` 会自动出现，4 个 `config_sync_*` 工具即可调用。

## 装到其他设备

同步插件自己不能同步自己（先有鸡还是先有蛋），所以每台设备先手动装一次：

1. 把本目录打出的 `local-dsh-config-sync-0.3.0.tgz`（或整个目录）拷到目标设备。
2. 在 **Plugins → Add plugin** 里选该 tgz/目录，或让 agent 用 `plugin_manager install_bundle` 传绝对路径。
3. 每台设备设置各自的 `deviceLabel`，WebDAV 地址与两个口令引用保持一致。

## 日常用法

- `config_sync_push({ dryRun: true })`：只生成本地快照到 `$DSH_HOME/dsh-config-sync/last-push.json`，用来核对会推送什么。
- `config_sync_push({})`：上传 `manifest-<deviceId>.json`。
- `config_sync_push({ confirmSecrets: true })`：本设备开启密钥同步时，确认本次上传包含密钥。
- `config_sync_push({ includeLocalBundles: ["@local/dsh-companion"] })`：单独同意上传某个本地路径插件的包内容；不传这个参数时一个字节都不上传，只带清单里的名字与版本。
- `config_sync_pull({})`：只出计划（配置行 / bundle / 密钥）。
- `config_sync_pull({ apply: true })`：执行计划；密钥还需 `confirmSecrets: true`，本地路径插件还需 `installLocalBundles: true`（可再用 `localBundles: [...]` 只装其中几个）。

## 冲突与安全

- 每行配置带哈希与上次同步基线：两边都改过时标记冲突并跳过，先预览再决定。
- 密钥默认不参与；开启后每次推送、每次写入都必须显式确认，缺省拒绝。
- 远端密钥文件用同步口令派生（scrypt + AES-256-GCM）加密；明文不会离开本机。
- WebDAV 口令与同步口令只从 `credentials` 读取，不写进配置行。

## 服务器（npm 安装的 dsh）

`npm i -g @deepseek-ai/dsh` 装出来的 CLI **不带 pnpm**，而 `dsh plugin` 就是把参数转发给 profile 目录里的 pnpm，所以必须先让那台机器有 pnpm：

```bash
node -v                      # dsh 0.2.2-rc.5 要求 >= 24.9
dsh --version                # 期望 0.2.2-rc.5
npm i -g pnpm@11             # 或 corepack enable pnpm
pnpm -v
```

然后二选一：

```bash
# A. 用服务器上的 Web GUI 装（推荐，它会处理 bundle 选中与激活）
dsh web                      # 打开 Plugins → Add plugin → 填 git 地址
```

```bash
# B. 命令行只做 pnpm 安装，还需要在 GUI 或 profile 里选中该 bundle
dsh plugin --profile web add git+https://github.com/IfTimeee/dsh-config-sync.git -w
```

之后在 `~/.dsh/.credentials.yaml` 写 `DSH_SYNC_WEBDAV_PASSWORD` / `DSH_SYNC_PASSPHRASE`，再用 `config_sync_configure` 配地址。若 `dsh web` 由 systemd 托管，注意服务的 PATH 里要有 `pnpm`（通常在 `/usr/local/bin`）。

## 安装报错

**`Command failed with ENOENT: spawn pnpm ENOENT`** —— 不是仓库的问题，是执行安装的那个进程环境里找不到 `pnpm`。

注意这两种情况不一样，很容易被混在一起：

- **你在 shell 里能跑 `pnpm -v`**，但 `dsh web`（或桌面端进程）跑不起来 —— 那个进程的 `PATH` 里没有 pnpm 所在目录。本插件的失败提示会直接打印它实际使用的 `PATH` 和 `PNPM_HOME`，`config_sync_status` 也会显示 `PATH 中的 pnpm：<路径或未找到>`，照这两条加目录或设 `PNPM_HOME`，然后**重启 dsh**（不是刷新页面）。
- **机器上根本没装 pnpm** —— 先装：`npm i -g pnpm@11` 或 `corepack enable pnpm`。

DSH Desktop 自带 pnpm 运行时（本机实测 11.28.5，位于 `$DSH_HOME/dsh-runtimes/.../pnpm`），安装插件时用它，不依赖 PATH；而 npm 安装的 `dsh` CLI、DSH 的终端面板、以及服务器/安卓设备可能没有。本机 PATH 上的 pnpm 是 11.21.0，与自带运行时不是同一个。

按环境选一种：

- **DSH Desktop**：Plugins → Add plugin，选本地目录或填仓库地址。
- **命令行（PATH 有 pnpm）**：先 `git clone`，再 `dsh plugin --profile <profile> add <本地目录绝对路径>`。
- **命令行（PATH 没有 pnpm）**：用绝对路径调 pnpm，或先把 node 的全局 bin 目录加进 PATH；也可以直接用 Desktop 的 GUI。
- **服务器 / 安卓**：先 `pnpm --version` 确认那台有 pnpm；没有就先装 Node 22 + pnpm，或把 `pnpm pack` 出的 tgz 拷过去用 GUI 安装。

`https://github.com/IfTimeee/dsh-config-sync` 和 `git+https://github.com/IfTimeee/dsh-config-sync.git` 都能作为安装 spec；后者更明确，便于以后按 commit 更新。

## 设置页

装好并激活后，设置面板里会出现独立一页 **配置同步**（位置在「Agent 预设」之后、「桌面端」之前）：

- **连接** 卡片：WebDAV 地址、用户名、远端目录、设备名，以及「允许同步 API 密钥」；点 **保存连接** 写入插件自己的配置行（volatile 字段，不重启插件）。
- **同步** 卡片：**推送到远端** / **预览远端** / **应用到本机**。
  - 顺序是被强制的：**没预览过，「应用到本机」是禁用状态**，先点「预览远端」看到计划（会改哪些行、装哪些插件、写哪些密钥），按钮才启用，并显示预览生成时间。
  - 保存连接或完成一次推送/应用后，预览作废，需要重新预览。
  - 推送与应用都是两步：先弹确认卡片，再点 **确认上传并推送** / **确认应用** 才执行。
- **本地插件内容** 卡片（可收起，默认有内容时展开），分两个方向：
  - **本机（推送方向）**：本机所有 `link:` / `file:` 安装的插件、文件数、大小、远端是否已有其包内容。列表以 `pluginManager` 记录的安装来源为准（不只看 profile 的 `package.json`），因此 pnpm 改写过依赖写法、或从目录安装的插件也能识别。**默认不勾选**，勾了才上传文件；取消勾选不删除远端已有的包。
  - **远端快照里的本地插件（应用方向）**：**点过「预览远端」之后才列出**这次可安装的本地插件包（本机还没装也能看到），默认勾选，只作用于「应用到本机」。
- **最近一次结果** 卡片：上一次动作的完整输出（配置行、插件、密钥、安装诊断）。
- 页脚：`配置版本 · 密钥同步开关 · 地址 · Host x.y.z / 页面 x.y.z`——**两个版本必须一致**，不一致时卡片里会直接提示；浏览器刷新只换页面文件，Host 代码要重启 dsh 才换。
- 开启「允许同步 API 密钥」后，同步卡片会出现「本次操作包含密钥」的确认勾选；不勾选时按钮禁用，Host 侧也会拒绝。
- 页面通过 `/config-sync` 这条只读资源路由调用 Host：请求必须带 `x-config-sync: 1` 或同源，且 `Sec-Fetch-Site` 为 `same-origin`；动作走查询参数（资源路由只应答 GET/HEAD，POST 会被 405）。未通过 DSH 连接校验的请求在路由前就被拒绝。

页面拿不到 `settings` Remote、桥接接口返回 403、或插件未激活时，页面会直接显示原因，工具栏里的四个 `config_sync_*` 工具仍然可用。

## 已知边界

- 不自动升降级已安装 bundle 的版本，只报告差异。
- `configEditor` 只能改已存在的配置行；远端有、本地没有的行（通常是缺 bundle）只报告。
- 本地路径插件在目标设备上落到 `$DSH_HOME/dsh-config-sync/bundles/<name>/` 后按路径安装，绝对路径因设备而异。
- 自签证书尚未支持，请让系统信任该证书。
- 部分 nginx DAV 服务要求集合以尾斜杠创建（`MKCOL /dir/` 才有 201，不带斜杠返回 409）；插件创建目录时一律带尾斜杠，遇到 `405` 视为已存在。

## 本地自测

仓库自带一个最小 WebDAV 端点，用于在没有真实服务器时验证 push/pull：

```sh
node test/webdav-server.js        # 监听 http://127.0.0.1:8765
```

然后 `config_sync_configure({ baseUrl: "http://127.0.0.1:8765" })`，走一遍推送、预览与拉取。它只实现 MKCOL / PROPFIND / PUT / GET / DELETE，数据在内存里，进程结束即丢。

## 许可证

[MIT](LICENSE)


