# JLPT N5–N1 日语词汇网站数据包（Antigravity 即用版）

共收录 **7,174** 个词条（完整覆盖 N5–N1 全部像素词卡及对应日/中例句）：

| 级别 | 词数 | 文件 |
| :--- | ---: | :--- |
| N5 | 200 | `data/levels/N5.json` |
| N4 | 570 | `data/levels/N4.json` |
| N3 | 1,676 | `data/levels/N3.json` |
| N2 | 1,711 | `data/levels/N2.json` |
| N1 | 3,017 | `data/levels/N1.json` |

## 目录结构

- `data/manifest.json`：词库元数据、各级别与 12 大主题统计、图片路径模板
- `data/search_index.json`：轻量级全局搜索索引（适合前端首屏快速加载）
- `data/levels/N5.json` … `N1.json`：按 JLPT 级别拆分的完整词条
- `data/topics/*.json`：按 12 大主题拆分的完整词条（部分词条可同时属于 2 个相关主题）
- `data/all_words.json`：合并后的完整 7,174 词 JSON（适合导入数据库或 Firestore）

## 主题一览（12 类）

| 主题 | Slug | 词数 | 文件 |
| :--- | :--- | ---: | :--- |
| 日常生活 | `daily_life` | 212 | `data/topics/daily_life.json` |
| 人际社交 | `social` | 246 | `data/topics/social.json` |
| 情感心理 | `emotion` | 283 | `data/topics/emotion.json` |
| 职场商务 | `work_business` | 283 | `data/topics/work_business.json` |
| 经济金融 | `economy` | 179 | `data/topics/economy.json` |
| 法律政治 | `law_politics` | 218 | `data/topics/law_politics.json` |
| 社会新闻 | `society_news` | 2,157 | `data/topics/society_news.json` |
| 自然环境 | `nature_env` | 159 | `data/topics/nature_env.json` |
| 科技医疗 | `tech_medical` | 380 | `data/topics/tech_medical.json` |
| 文化艺术 | `culture_art` | 253 | `data/topics/culture_art.json` |
| 教育学习 | `education` | 422 | `data/topics/education.json` |
| 动作状态 | `actions_states` | 2,906 | `data/topics/actions_states.json` |

## 单条词库字段说明

- `id`：唯一编号（如 `N1-3001`）
- `level` / `order`：JLPT 级别与卷内序号
- `head` / `kana` / `furigana`：词形、假名读音与注音
- `pitch`：声调标注（如 `0 平板型`、`1 頭高型`）
- `pos`：词性说明（中文）
- `zh`：精简中文释义数组（方便列表展示与检索）
- `senses`：完整多义项结构（含 `gloss`、`context`、`examples`）
- `eng`：英文释义
- `kanji`：汉字拆解与释义数组
- `topics` / `topic_slugs`：归属主题中文名与英文文件名
- `example`：`{ jp, zh, hl }`，与像素插画对应的日文例句、中文翻译和高亮词
- `image`：相对图片路径（如 `N1/3001_主権.jpg`），前端只需配置 `IMAGE_BASE_URL` 拼接即可

## 放进 Antigravity 的使用方式

1. 解压本压缩包，把 `data/` 文件夹直接放到你的网页项目根目录下。
2. 告诉 Antigravity：
   > 请读取 `data/manifest.json`，用 `data/search_index.json` 做全局即时搜索，点击级别或主题时按需加载 `data/levels/*.json` 或 `data/topics/*.json`。图片路径统一用 `IMAGE_BASE_URL + item.image` 拼接，兼容手机端与桌面端浏览，并保留收藏夹功能。

## 数据署名

基础词义与英文释义整理自 **JMdict / EDRDG** 词典数据（CC BY-SA 4.0），如将网站公开上线，请在页脚注明来源。
