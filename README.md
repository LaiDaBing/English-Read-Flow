# ReadFlow 云端部署指南（免费生成公网网址，手机/电脑都能用）

本项目已内置 **Cloudflare Pages Functions**（`functions/api/`），**零构建步骤、零服务器费用、无需 API Key**。部署完成后会得到一个类似 `https://readflow-xxx.pages.dev` 的公网网址，直接发给朋友，手机和电脑点开就能用（每个人的生词本独立保存在各自浏览器里）。

---

## 推荐方式：通过 GitHub + Cloudflare Pages 免费上线（3 分钟）

1. **上传项目到 GitHub**
   - 注册/登录 [GitHub](https://github.com)，点击右上角 **+** → **New repository**，建一个仓库（比如 `readflow-english`）。
   - 点击 **uploading an existing file**，把本文件夹里的以下内容拖进去上传并提交（注意：**不要上传 `data/` 文件夹**）：
     - `public/`（整个文件夹）
     - `functions/`（整个文件夹）

2. **在 Cloudflare Pages 一键发布**
   - 注册/登录 [Cloudflare Dashboard](https://dash.cloudflare.com/)（免费账号即可）。
   - 左侧菜单点击 **Workers & Pages** → **Create** → 选择 **Pages** 标签 → **Connect to Git**。
   - 授权并选择你刚才创建的 `readflow-english` 仓库。
   - 构建配置填法（最关键的两项）：
     - **Framework preset**：选 `None`
     - **Build command**：留空
     - **Build output directory**：填 `public`
   - 点击 **Save and Deploy**，等待约 30 秒。

3. **拿到网址分享给朋友**
   - 部署成功后页面顶部会显示一个 `https://xxx.pages.dev` 网址，手机、Mac、Windows 打开都能直接阅读、查词、双语对照和遗忘曲线复习！
   - 如果想让国内直连访问更稳，也可以在 Cloudflare Pages 的 **Custom domains** 里绑定一个自己的域名。

---

## 数据与隐私说明
- 云端模式下，每位访问者的生词本、遗忘曲线进度和阅读设置都**保存在各自的浏览器本地（`localStorage`）**，互相完全隔离。
- 在网页「生词本」右上角支持随时 **导出 / 导入 JSON 备份**，换设备也不丢数据。
