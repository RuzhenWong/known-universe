# 星穹志 Astra Cognita

天文科普网站：用公开的科学数据重建太阳周围 120 光年的星空，外加系外行星、天象日历、地球天文台、银河系与深空天体。中 / 英 / 西三语。
（2026-12 之前是一款放置游戏；旧版源码备份在 `../dist/known-universe-src-20261220.tar.gz`。）

## 结构
- `server/` Spring Boot 2.7 + MyBatis-Plus，默认内嵌 H2（MySQL 模式），可用 `KU_DB_URL/KU_DB_USER/KU_DB_PASS` 换库
  - `astro/` 星表、系外行星匹配与估算、星座、日月行星位置
  - `service/` 数据集更新（校验 → 启用 → 可退回）、天象、管理员、备份
  - `resources/static/` 前端：原生 JS + Three.js；文案在 `js/i18n.js`，导览与知识卡片在 `js/learn.js`
- `tools/` 数据处理脚本，`data-raw/` 原始数据
- `run-local/` 本地实例

## 更新数据
管理员登录（“关于”页底部）→ 管理。新数据先校验，不合格不会启用；每个数据集都能退回上一版。

| 数据集 | 来源 | 怎么更新 |
|---|---|---|
| 系外行星 | NASA Exoplanet Archive | 后台一键更新；每天自动检查 |
| 卫星星历 | JPL Horizons | 后台一键更新；服务器连不上 JPL 时，本机运行 `python3 tools/fetch_ephemeris.py`，上传 `static/data/moons.json` |
| 小天体 | JPL SBDB | 同上，脚本是 `tools/prep_smallbodies.py`，上传 `static/data/smallbodies.json` |
| 恒星星表 | HYG + ESA Gaia | 后台只检查新版本；在本机重建后上传 `stars.json` |

重建星表（盖亚查询约需十几分钟，不要并行跑多份）：
```bash
curl -L -o data-raw/hyg.csv <codeberg.org/astronexus/hyg 的 /media/ 链接，raw 链接只是 LFS 指针>
python3 tools/fetch_gaia.py          # 120 光年内的盖亚源 → data-raw/gaia.csv
python3 tools/fetch_gaia.py 120 hip  # 依巴谷恒星的盖亚视差 → data-raw/gaia_hip.csv
python3 tools/prep_catalog.py        # → server/src/main/resources/data/stars.json
python3 tools/prep_sky.py            # 背景星空，随程序发布
```
恒星编号固定在 `data-raw/gaia_ids.json` 和 `data-raw/aliases.json`，这两个文件要保留。

## 嵌入超级学堂（Ultra Study）
超级学堂用 iframe 打开本站，网址带 `?lang=…&host=ultra-study`。`static/lib/ultra-study-bridge.js` 是对方提供的适配脚本副本，`js/app.js` 里的 `host` 负责跟随语言（不改访客自己保存的语言）、走完导览时发贴纸。单独打开本站时 `host` 为 `null`，行为不变。
nginx 不要给 `/universe/` 加 `X-Frame-Options` 或限制性的 `frame-ancestors`，否则嵌入会失效。

## 运行与测试
```bash
cd server && JAVA_HOME=/Library/Java/JavaVirtualMachines/temurin-8.jdk/Contents/Home mvn package
PORT=8091 ../run-local/start.sh
```
环境变量：`KU_PORT`(8090)、`KU_DATA`(./data)、`KU_ADMIN_USER` / `KU_ADMIN_PASSWORD`（首次建立管理员，至少 12 位）、`KU_AUTO_UPDATE`(true)。

## 恒星、行星与大尺度宇宙的画法
- `js/starlook.js`：恒星表面、日珥、日冕和剖面。按温度、半径、质量分为对流、热星、巨星、白矮星、褐矮星五类；除太阳外都是推断，不是影像。日冕图案是预先算好的贴图（省显卡）。
- `js/render.js`：行星着色器；外观由 `astro.js` 的 `planetLook()` 按类型和温度决定，每一类都要在 `basis.*` 里写明依据。
- `js/cosmos.js`：本星系群、星系团、拉尼亚凯亚、宇宙网、可观测宇宙。有名字的天体用星表方向和距离，其余的点和流线是生成的示意，页面上已注明。各层在视野够大时才生成。
- `js/textures.js`：星球贴图分三步加载（平均色 → `tex/previews.webp` 小图 → 靠近时才下载的高清图），星云照片需要时才下载。`.webp` 由同名 `.jpg` 原图生成（质量 80）；换原图后要重新生成 `.webp` 和小图，并更新 `LIST` 里的顺序和平均色。
- `js/structure.js`：剖面、旋臂和比例阶梯的三语文字。
- 太慢时真实比例视图会自动降低分辨率（`realview.js` 的 `adapt`）；控制台设 `ku.debug` 可固定画质并得到 `window.__ku`。

## 部署（39.106.20.204）
源码在服务器上构建：同步到 `/www/wwwroot/known-universe/src-build`，运行 `deploy.sh`（保留 `known-universe.jar.prev`）。`static/tex` 贴图只在服务器的 src-build 里，同步时不要删。
nginx 路由 `/universe/`：`/www/server/panel/vhost/nginx/extension/a.bb/known-universe.conf`。

## 数据许可
- HYG v4.4 © astronexus，CC BY-SA 4.0
- Gaia DR4：ESA/Gaia/DPAC，**CC BY-NC 3.0 IGO，仅限非商业使用**（星表中源自盖亚的部分沿用此许可）
- NASA Exoplanet Archive · JPL Horizons / SBDB · USGS · Solar System Scope（CC BY 4.0）· three.js（MIT）
