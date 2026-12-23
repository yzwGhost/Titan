# 行星发动机建设微缩场景 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement task-by-task. Steps use checkbox (`- [ ]`) syntax.

**Goal:** 交付一个独立 Vite + TypeScript + Three.js 工程，浏览器打开即是可交互的《流浪地球》风格行星发动机建设微缩沙盘，带地质剖面、完整施工区与持续动态。

**Architecture:** `src/config.ts` 固定尺度与节奏；`render/` 负责程序化纹理、三渲二材质与后处理；`world/` 用 Batcher 按材质合并静态几何搭建底座、发动机与四大功能区；`machines.ts` 产出塔吊/门吊/履带吊/车辆/机械臂/工人等可动构件；`systems/` 以统一时间驱动吊装、交通、粒子、天气、核心测试与警示灯；`core/` 负责渲染器、相机、画质与主循环。

**Tech Stack:** Vite · TypeScript · Three.js 0.188 · three/addons（EffectComposer、UnrealBloomPass、SMAAPass、OutputPass、BufferGeometryUtils）。

**Spec:** `docs/superpowers/specs/2026-12-22-planetary-engine-diorama-design.md`

## Global Constraints

- 无任何 UI/HUD/文字/按钮/网格/坐标轴；背景为浅灰蓝渐变。
- 全部几何与纹理运行时程序化生成，不请求外部资产。
- 默认相机：东南方向、45° 俯视。
- 地面 y=0，底座 200×200、y∈[-22,0]；单位米。
- 类型检查 `pnpm exec tsc --noEmit` 与构建 `pnpm build` 必须通过。

## Review Focus

- 小屏/窄视口下默认构图是否仍完整框住底座与发动机。
- 触屏双指缩放/平移与鼠标操作冲突。
- 页面切到后台再回来时动画是否跳变（Clock 与 visibilitychange）。
- 低性能设备自动降低像素比/关闭 SSAO 后是否仍正常渲染。
- WebGL2 不可用时不得白屏崩溃（控制台报错即可，无 UI）。

## 文件结构

- `index.html`, `src/style.css`, `src/main.ts` — 入口与全屏画布
- `src/config.ts` — 尺度、色彩、相机、节奏、粒子预算
- `src/core/CameraRig.ts` — 自定义轨道/平移/缩放相机与惯性
- `src/core/Stage.ts` — 渲染器、后期链、自适应画质、循环
- `src/render/textures.ts` — Canvas 程序化纹理
- `src/render/materials.ts` — 三渲二材质库
- `src/render/post.ts` — 轮廓线着色器与后期组装
- `src/world/Batcher.ts` — 几何批处理与基础体工具
- `src/world/base.ts` — 底座、雪地、地层、剖面结构与自然细节
- `src/world/engine.ts` — 发动机各层、基坑、脚手架、能量腔
- `src/world/site.ts` — 道路与四个功能区、围栏、灯光点等静态件
- `src/world/machines.ts` — 可动机械与车辆、工人几何构建器
- `src/systems/*.ts` — 吊装、交通、工人、粒子天气、核心测试与灯
- `src/world/world.ts` — 组装静态世界并收集系统需要的句柄

## Tasks

### Task 1: 工程骨架与构建可运行
Files: `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `src/style.css`, `src/main.ts`
- [ ] 初始化 Vite TS 工程，安装 `three`、`@types/three`。
- [ ] `main.ts` 创建渲染器与一个占位立方体，`pnpm build` 通过，浏览器可打开。
- [ ] 提交 `chore: scaffold vite three project`。

### Task 2: 相机、主循环与配置
Files: `src/config.ts`, `src/core/CameraRig.ts`, `src/core/Stage.ts`
- [ ] 实现自定义相机：默认东南 45°、左键旋转、右键/Shift 平移、滚轮平滑缩放、惯性阻尼、俯仰与目标点限制、触屏双指。
- [ ] 实现渲染循环、窗口尺寸响应、页面可见性暂停、帧时间自适应像素比。
- [ ] 验证：旋转 360°、平移、缩放到 18m，无穿透与抖动。

### Task 3: 程序化纹理与三渲二材质
Files: `src/render/textures.ts`, `src/render/materials.ts`
- [ ] 生成混凝土、雪、警示斜纹、结冰渐变、发光点等纹理与柔和色阶梯度图。
- [ ] 建立材质库并注入金属环境反射与轮廓光；验证高光与色阶效果。

### Task 4: 后期处理
Files: `src/render/post.ts`, `src/core/Stage.ts`
- [ ] 组装 自研 SSAO → Bloom → 轮廓线 → Output → SMAA。SSAO 与轮廓线共用一次深度+法线预渲染，粒子与发光点不参与。
- [ ] 验证：小零件轮廓干净，无满屏黑线；泛光只作用于发光件。

### Task 5: 底座与地质剖面
Files: `src/world/Batcher.ts`, `src/world/base.ts`
- [ ] 雪面地形、四侧地层、南东主剖面（筏板、桩群、地连墙、管廊、电缆、支撑柱）、积雪与冰凌、裸岩。
- [ ] 验证：默认视角两面剖面可读；旋转到北、西面同样有内容。

### Task 6: 发动机主体
Files: `src/world/engine.ts`
- [ ] 承台、扶壁、井筒、能量腔（可动瓣片与核心发光体）、平台栏杆、承载环（缺 3 段）、喷口骨架、脚手架、施工升降机、基坑与栈桥。
- [ ] 返回核心发光材质、瓣片、流光管材质、升降机等系统句柄。

### Task 7: 道路与四大功能区
Files: `src/world/site.ts`, `src/world/world.ts`
- [ ] 环形路、支路、坡道、功能区建筑与堆场、塔吊基座、各类静态道具与暖光点。
- [ ] 验证：默认视角四个区域各有识别物，密度均衡。

### Task 8: 机械与人物构建器
Files: `src/world/machines.ts`
- [ ] 塔吊、门式起重机、履带吊、平板车、搅拌车、补给车、雪地车、挖掘机、机械臂、模块房/拌合楼/油罐/烟囱/集装箱/护栏等构件；工人分件几何。
- [ ] 每个可动件暴露命名节点以便系统驱动。

### Task 9: 动态系统
Files: `src/systems/cranes.ts`, `traffic.ts`, `workers.ts`, `particles.ts`, `lights.ts`, `src/main.ts`
- [ ] 塔吊周期吊运与焊花触发；门吊/履带吊动作；车辆沿样条停靠；机械臂焊接周期。
- [ ] GPU 粒子：飘雪、风雪阵、蒸汽、焊花；工人沿路径行走与定点作业。
- [ ] 核心 22s 测试周期、管道流光、警示灯分组闪烁。
- [ ] 验证：60 秒内可观察到全部动态类型，并长时间运行不漂移。

### Task 10: 性能、截图与收尾
Files: 全部
- [ ] 构建、无头 Chrome 截图检查默认构图与近景；调整光照/材质/密度。
- [ ] 统计 renderer.info：draw call 与三角面；必要时合并或减量。
- [ ] 最终 `pnpm build` 通过，README 简述运行方式。

## 执行结果

全部任务已实施完成（2026-12-22），实际落地与计划的差异：

- 发动机由“细长井筒”改为参考图确认的宽体鼓形方案（见设计文档 v2）。
- 默认俯角设为约 36° 并加垂直镜头偏移，以完整框住底座；窄屏自动拉远。
- 后处理按实际实现为自研深度/法线 SSAO + Bloom + 墨线描边 + ACES + SMAA。
- 静态/动态几何按材质批处理；实测约 93 万三角面，1600×900 无头 Chrome 截图验证六个机位，`pnpm build` 通过。

### 后续修订

- v3：底座 200→240m，发动机整体放大 1.16 倍，12 根固定支撑柱加粗约 45%，道路/功能区/塔吊/相机/粒子范围同步调整；重新截图核对默认、剖面、发动机近景与核心测试机位。

### v4 修订（2026-12-23）

- 按用户确认的改造理解图重写 `engine.ts`：环形凹坑 + 8 根放射肋梁 + 8 个设备扇区 + 带圆形凹盘塔帽的矮壮塔体；移除旧的阶梯圆台、12 根固定支撑柱与开口冠环。
- 对接已有系统：`FlameSystem`/`CoreSystem`（顶部圆盘燃烧单元、内壁发热与启动火焰柱）、塔吊（外移并加长吊臂、主塔吊对位 `topY`）、升降机、管道流光、固定焊花与工人环墙步道。
- 重新生成 README 所引用的 5 张截图与 `cutaway.png`，更新 README 与设计文档。

### v5 规划（2026-12-23，已确认，尚未实施）

统一 1:200 比例：底座 240m = 48km；发动机外径 150m、总高 40m（地上 30.2m、地下 10m），肋梁夹角 34°、爪脚顶地下环墙、8 道尖拱连拱、3 座跨墙高架桥（45°/180°/270°，终点发射管基部 −2.5m）、坑底 150 栋城市高楼（1–6.5m）、工程机甲/巡检机替代人物、塔吊与功能区按 1:200 重定尺寸。详细数据见设计文档 v5 节与设计图 `refs/design_v5_*.png`。

高架桥路径补充（用户确认）：三座桥必须走扇区中线（45°/180°/270°），从拱洞下方、两肋之间的空档通过，**不得穿过或压到肋梁**；主线在半径约 38.5m 端头平台结束（肋间净宽约 7.7m），再用 1.4m 宽封闭燃料连廊接入发射管基部；桥墩只落在扇区中线街区间，不碰肋梁/爪脚/连拱。

### v5 实施（2026-12-23，完成）

- 重写 `engine.ts`：按 1:200 标高表压扁塔体、34° 沙漏形肋梁爪脚顶入 10m 深地下环墙；新增 8 道尖拱连拱、约 200 栋坑底城市高楼（规律节距 + 抖动、22 栋地标）、三座跨墙高架桥（含端头平台与 1.4m 封闭燃料连廊、桥墩、路灯、车辆曲线）。
- 连拱修正（用户反馈“和参考图不一样”）：删除中段独立拱圈与实心星形裙座，改为肋梁头部之间（局部 r 33.6–37.6）的厚尖拱腹板：拱脚 4.8m、拱腹顶 14.3m、拱顶 18.4m，装甲外壳与肋梁连续（含压条、分缝、黄色冠标、雪、拱腹灯、拱脚块、撑肋）；上方加开口环梁与环箍；固定焊花点移到拱顶（r≈41.3m、y≈18.65m）。
- `base.ts` 核心体顶面降至 −11.5m、雪地开口 71.8m，让 10m 深坑真正可见。
- `site.ts` 四个功能区各用独立 Batcher 并按 0.4 比例关于区中心缩放，车辆/机械臂/灯光/粒子规格同步变换；SE 门架与道路适配；新增 `GATE_R`、`zonePoint` 导出。
- `cranes.ts` 塔吊缩为 5.8–7.6m（组缩放），负载尺寸适配；`machines.ts` 所有吊物支持 `loadScale`。
- `traffic.ts` 重写：工程车 0.11 缩放、桥面燃料运输车 6 辆往返、`WorkerSystem` 替换为 `MechSystem`（0.4–0.5m 工程机甲/巡检机）。
- `main.ts` 焊花位置、QA 机位（新增 `bridge`、`pit`）、`MechSystem` 接入；`lights.ts` 升降机行程与核心光强；`flame.ts` 火焰高度；`config.ts` 相机 445m/偏移 0.26。
- 新增程序化 `createCityFacadeTextures` 与 `cityA/B/C` 材质；README、设计文档及 8 张文档截图同步更新。
- 验证：`pnpm exec tsc --noEmit`、`pnpm build` 通过；1600×900 无头 Chrome 截图核对默认/发动机/圆盘/坑底城市/高架桥/预热/启动/剖面；统计约 116.2 万三角面、2082 次绘制调用、60fps。

### v6 实施（2026-12-23，完成）

- 用户确认发射管外壁 10m / 内壁 9.2m，并选 A 方案（裙座轮毂）。`engine.ts` 重写 `buildTower`：新增真实 2km 半径的细长发射管（下段可见 + 8 个燃料门）、深色钟形裙座轮毂（11.2→37.8m，8 主撑肋 + 8 次肋 + 环箍 + 折缝 + 灯/雪）、收细的中段机舱/环梁/白帽/护栏圈/燃烧阵列与扶翼；肩环圆筒改为开口并加窄环形步道、内外栏杆与 16 根径向箱形梁；4 个伺服舱移到轮毂外侧。
- `buildBridges` 向内延伸桥面/栏杆/灯/桥墩到 r=15.8m 端头平台，1.4m 封闭连廊接发射管 r≈10.5m 燃料门，桥墩加 r=24m；车辆曲线延长；`buildCity` 向中心扩至 281 栋（内圈无缝、桥走廊避让）；`buildPulsePipes` 增加发射管下段 4 条流光；排汽口、升降机、机器人座、核心灯、火焰半径/高度与 QA 机位同步更新。
- 新增 `hub/hubBack` 深色装甲材质；修复肩环圆筒封顶遮住轮毂的 bug（改开口）。
- 验证：`tsc --noEmit`、`pnpm build` 通过；文档 8 张截图更新；QA 统计 fps 60、calls 2093、triangles 1,238,509。

- 修复连续发射管：`buildTower` 中发射管改为整根连续圆筒（−10m→+29.0m + 顶部护栏圈内缘 29.0–30.15m），中段补 6 道环箍、24 根竖肋与 4 条流光；解决上下管身不连通/轮毂内透空的问题。

### v7 实施（2026-12-23，完成）

- 用户提供顶部推进器工程建模参考图（7 扇区）并要求重做。`buildTower` 移除旧顶盘/燃烧阵列/桅杆与旧顶环，新增：白色顶面甲板（28.4m）、14 段齿顶机匣、7 道橄榄绿压顶放射导流墙（45° 起，每 360°/7）、7 块楔形平台各 15 个截锥喷口（共 105 个，暗红余烬芯）、中央机械枢纽（喉口/双铬盘/6 阀盖/罐/管线/梯）、7 组黄色检修桁架、机匣/喉口发热层与航标灯；白帽筒缩短为 26.0–28.4m，发射管改为 −10→28.4m。
- 新增材质 `olive / chrome / nozzle`；`CoreSystem` 的 ember/hot、核心灯与火焰灯强度按窄推进器重新标定；`flameBase` 改 30.45m、`coreLightPos` 31.4m；QA 机位 `crown` 更新并新增 `thruster`。
- 验证：`tsc --noEmit`、`pnpm build` 通过；文档 8 张截图更新；QA 统计 60fps / 2105 calls / 1,484,829 tris。
