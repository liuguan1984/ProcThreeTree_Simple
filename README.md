# ProcThreeTree_Simple

本项目是 [ProcThreeTree](https://github.com/SamG-Coder/ProcThreeTree)（v2.33.1，MIT License）的精简核心版，用于辅助将 HTML + JS + Three.js 实现的程序化树木/植物生成引擎改写为 **C++ Windows 桌面版**。

仓库内保留了完整的核心算法源码与可正常运行的精简版 Web Studio 参考工程，移除了文档预览图、编译产物、多引擎插件、测试集、示例资源、多余语言包及嵌入式 BERT-Tiny 模型文件。

## 精简前后对比（不含 `.git` / `node_modules` / `dist`）

| 指标 | ProcThreeTree（原版） | ProcThreeTree_Simple（精简版） |
| --- | ---: | ---: |
| 文件数量 | 3,648 | 598 |
| 总体积 | 150.50 MB | ~9.68 MB |

## 目录说明

| 目录 / 文件 | 角色 | 说明 |
| --- | --- | --- |
| `src/` | **C++ 改写核心目标** | 100% 原样保留（329 个文件，4.94 MB）。包含程序化树干/枝条/根系/叶片/花果生成、规则系统、材质与贴图合成、物候、LOD、Impostor、风场、骨骼绑定、碰撞体、森林、岩石、垂吊植物及着色器图等核心逻辑。 |
| `editor/` | **UI / 视口 / 着色器参考** | 保留完整 Studio 前端代码、样式、GLSL 着色器、`library-stats.json` 及 `engines/` 导出模板（因 `editor/scene-components.js` 与 `editor/scene-export.js` 静态引用）。同时保留被静态引用的 `charred-gum.webp`、`dry-gum-grain.webp`、`red-gum-end.webp` 及 `editor/shader/examples/*.webp` 预览小图，确保工程开箱即用。 |
| `editor/images/` | 缩略图资源（已精简） | 保留构建必需的 `human-silhouette.png`，并保留 4 张示例缩略图（`0.webp`–`3.webp`）。 |
| `editor/locales/` | 多语言包（已精简） | 保留 `en-US.json` 和 `zh-CN.json`；`index.js` 已改为 `import.meta.glob('./*.json')`，后续补放其他语言包即可自动识别。 |
| `editor/tree-prompt/` | 文本生树模块（已移除 AI 模型） | 保留前端解析逻辑与许可证文件，移除 655 KB 的 `english.bin`；`ui.js` 已改为 `import.meta.glob('./english.bin')`，缺失时给出提示且不影响构建运行。 |
| `docs/` | 最小运行时数据与示例预设 | 仅保留 `docs/treegen.svg`（图标，被 `editor/index.html` 引用）、`docs/phenology/michigan-phenology.json`（物候表，被 `src/phenology.js` 静态引用），以及 `docs/files/trees/` 下的 2 份示例预设（`silver-birch.json`、`english-oak.json`）。 |
| `package.json` / `package-lock.json` / `vite.config.js` | 构建与运行配置 | `package.json` 仅保留有效的 `dev` 与 `build` 脚本；依赖与锁文件与原版一致。 |

## 资源迁移对照表

当需要恢复完整资源或将资源迁移到 C++ 新项目时，按原路径直接复制即可（无需修改代码）：

| 原版 `ProcThreeTree` 路径 | 本项目对应路径 | 用途 | 当前状态 |
| --- | --- | --- | --- |
| `editor/images/*.webp` | `editor/images/` | 物种库预览缩略图（2,277 张，19.12 MB） | 保留 `0`–`3.webp` 示例 + `.gitkeep` |
| `editor/locales/*.json` | `editor/locales/` | 多语言翻译包（17 国语言，9.55 MB） | 保留 `en-US`、`zh-CN` + `.gitkeep` |
| `editor/tree-prompt/english.bin` | `editor/tree-prompt/` | 英文描述生树 BERT-Tiny 模型（655 KB） | 已移除，留 `.gitkeep` |
| `docs/files/trees/*.json` | `docs/files/trees/` | 树种工程示例预设 JSON | 保留 2 份示例 + `.gitkeep` |
| `docs/phenology/michigan-phenology.json` | `docs/phenology/` | 运行时物候数据（`src/phenology.js` 必需） | 已保留 |
| `docs/treegen.svg` | `docs/` | Studio 站点图标（`editor/index.html` 必需） | 已保留 |

### 已完全移除的非核心目录

以下目录均未被 `src/` 或 `editor/` 静态引用，已移除（如需查阅请参考原版 `ProcThreeTree`）：

- 根目录 `index.html`（52 MB，GitHub Pages 编译后的单文件产物）
- `docs/images/`（52.83 MB 文档预览图）及 `docs/` 下其他文档/教程目录
- `plugins/`（Unity / Unreal / Godot / Blender / GIANTS / Spawn 插件）
- `examples/sprites/`（5.86 MB 精灵示例图）
- `experiments/`、`test/`、`scripts/`、`.github/`、`CHANGELOG.md`、`.nojekyll`

## 本地运行与构建（参考对照）

需要 Node.js 22.12+：

```sh
npm ci
npm run dev      # 启动本地开发预览（WebGL2）
npm run build    # 构建 dist/index.html 与 dist/TreeGen.html
```

## 许可说明

- 核心代码及精简版沿用原项目 [MIT License](LICENSE)。
- 文本生树模块许可证说明见 `editor/tree-prompt/NOTICE.md` 与 `editor/tree-prompt/LICENSE-2.0.txt`；野外参考数据说明见 `src/studies/NOTICE.md`。
