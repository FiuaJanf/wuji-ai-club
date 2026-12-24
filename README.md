# 无界 AI 社团网站（wuji-ai-club）

华中农业大学生命科学交叉学院**无界人工智能创新协会**（无界 AI）的社团网站。

当前站点内容为 2026 年 12 月 6 日举办的「TRAE on Campus @华中农业大学 AI Coding Hackathon」活动回顾，包含活动介绍、现场照片墙、参赛作品、获奖榜单、招新入口与作品上传后台。站点为纯静态前端 + 单文件 Node.js 服务，**零第三方依赖、无需构建、无需数据库**，适合部署在任意一台装有 Node.js 20+ 的服务器上。

## 功能

- 首屏视频 / 海报背景与活动数据
- 活动回顾与时间线、评审嘉宾
- 现场瞬间图片墙（按场景筛选、灯箱大图）
- 参赛作品展示（赛道 / 获奖 / 可体验筛选、关键词搜索、详情弹窗）
- 获奖榜单
- 招新介绍与二维码、社团成员名单
- 作品上传页 `/upload.html`（队伍提交作品材料）
- 审核管理页 `/admin.html`（审核发布、删除、JSON 备份导入导出）

## 技术栈

- 前端：原生 HTML / CSS / JavaScript，无框架、无打包步骤
- 后端：Node.js 20 标准库 `http` / `fs` / `crypto`，无 npm 依赖
- 存储：文件系统（`UPLOAD_DIR` 下保存上传的作品 JSON 与图片）

## 目录结构

```
.
├── server.js              # HTTP 服务 + 上传/管理 API（零依赖）
├── package.json
├── public/                # 前端静态资源
│   ├── index.html         # 首页
│   ├── upload.html        # 作品上传页
│   ├── admin.html         # 审核管理页
│   ├── assets/            # CSS、JS、图片、视频
│   └── data/              # 站点内容数据（可直接编辑）
├── poster/                # 招新海报 HTML 源文件（不参与站点运行）
├── deploy/                # systemd 服务与 Nginx 反向代理示例
├── Dockerfile
├── docker-compose.yml
├── .env.example
├── build.sh / run.sh      # TRAE 部署平台使用的打包与启动脚本
└── LICENSE
```

## 本地运行

需要 Node.js >= 20。

```bash
node server.js
# 浏览器打开 http://localhost:8000
```

不设置任何环境变量时：主页公开访问，`/admin.html` 管理功能关闭。

需要测试上传与审核功能时：

```bash
# Linux / macOS
ADMIN_PASSWORD=your-admin-password UPLOAD_DIR=./data node server.js

# Windows PowerShell
$env:ADMIN_PASSWORD="your-admin-password"; $env:UPLOAD_DIR="data"; node server.js
```

## 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `8000` | 服务监听端口 |
| `UPLOAD_DIR` | 系统临时目录下的 `wuji-hackathon-uploads` | 作品上传数据存放目录，生产环境请指向持久化目录 |
| `ADMIN_PASSWORD` | 空 | 管理页 `/admin.html` 登录密码；留空则关闭管理功能 |
| `SHOWCASE_PASSWORD` | 空 | 展示页访问密码；留空则主页公开访问（社团官网建议留空） |

示例见 [`.env.example`](.env.example)。密码只通过环境变量提供，**不要把真实密码提交到仓库**。管理登录令牌每次启动随机生成，重启服务后需重新登录。

## 修改站点内容

所有文案与展示数据都在 `public/data/`，修改后刷新页面即可，无需构建：

| 文件 | 内容 |
| --- | --- |
| `site.config.js` | 站点文案：活动信息、时间线、评委、主办/协办、招新信息、社团成员名单、媒体报道等 |
| `teams.js` | 参赛队伍信息 |
| `works.js` | 参赛作品信息、截图与链接 |
| `gallery.js` | 现场照片、说明、分组与占位图 |
| `nova.js` | Nova 表情 SVG 素材 |
| `thumbs-l.js` / `thumbs-s.js` | 桌面端 / 移动端缩略图 |

图片放在 `public/assets/img/`，视频放在 `public/assets/video/`。

> 注意：`gallery.js` 中 `award` 组的照片同时用于下方「获奖榜单」卡片配图，删除数据会影响榜单配图；图片墙的显示过滤在 `public/assets/js/home.js` 的 `renderGallery()` 中。

## 部署到自己的服务器

### 方式一：Docker Compose（推荐）

```bash
cp .env.example .env      # 按需修改，至少确认 ADMIN_PASSWORD
docker compose up -d --build
```

- 服务监听宿主机 `8000` 端口
- 上传数据保存在命名卷 `wuji-data`（容器内 `/data`）
- 更新版本：`git pull && docker compose up -d --build`
- 查看日志：`docker compose logs -f`
- 健康检查：`curl http://127.0.0.1:8000/api/health`

### 方式二：systemd + Node.js 20

服务器已安装 Node.js 20 后：

```bash
sudo useradd --system --home-dir /opt/wuji-ai-club --shell /usr/sbin/nologin wuji
sudo git clone https://github.com/<your-name>/wuji-ai-club.git /opt/wuji-ai-club
sudo mkdir -p /var/lib/wuji-ai-club
sudo chown -R wuji:wuji /opt/wuji-ai-club /var/lib/wuji-ai-club

sudo cp /opt/wuji-ai-club/deploy/wuji-ai-club.service /etc/systemd/system/
sudo cp /opt/wuji-ai-club/.env.example /etc/wuji-ai-club.env
sudo nano /etc/wuji-ai-club.env        # 填写 ADMIN_PASSWORD 等
sudo chmod 600 /etc/wuji-ai-club.env

sudo systemctl daemon-reload
sudo systemctl enable --now wuji-ai-club
curl http://127.0.0.1:8000/api/health
```

- 若 `which node` 不是 `/usr/bin/node`，请修改 `deploy/wuji-ai-club.service` 中的 `ExecStart`
- 查看日志：`sudo journalctl -u wuji-ai-club -f`
- 更新版本：`cd /opt/wuji-ai-club && sudo git pull && sudo systemctl restart wuji-ai-club`

需要域名与 HTTPS 时，可用 `deploy/nginx.conf.example` 配置 Nginx 反向代理（把 `example.com` 换成自己的域名），再用 `certbot --nginx` 申请证书。

### 方式三：TRAE 部署平台

仓库保留了 `build.sh` / `run.sh`（打包输出到 `dist/`），按平台要求配置启动脚本、端口 `8000` 及 `ADMIN_PASSWORD` / `SHOWCASE_PASSWORD` 环境变量即可。

## 作品上传与审核

- 上传页：`/upload.html`，选择队伍后填写作品名称、简介、截图（最多 8 张，每张 ≤ 4MB）与链接
- 管理页：`/admin.html`，使用 `ADMIN_PASSWORD` 登录后可「发布 / 拒绝 / 删除」提交，并支持导出、导入 JSON 备份
- 上传数据保存在 `UPLOAD_DIR/submissions/<id>/`，迁移服务器前请先导出备份或完整拷贝该目录

## 数据与隐私

- 站点不含数据库，上传数据以文件形式保存在 `UPLOAD_DIR`，请做好备份与目录权限管理
- 活动照片由华中农业大学学通社与生命科学交叉学院新闻部同学拍摄，页面已注明摄影署名；公开发布或再分发前请确认已获得相应授权
- `site.config.js` 中 `showMembers` 默认为 `false`，不会在作品详情中展示参赛队员姓名
- 仓库中不包含任何真实密码或密钥

## 开源协议

代码以 [MIT License](LICENSE) 开源。照片、社团名称与 Logo 等素材版权归原权利人所有，不在 MIT 授权范围内。

## 致谢

- 字节跳动 TRAE 官方团队
- 华中农业大学学通社、生命科学交叉学院新闻部
- 所有参赛队伍与工作人员
