# 音樂與音效來源（CREDITS）

本遊戲所有音樂與音效皆為 **CC0 1.0（公有領域）** 素材，可自由用於個人與商業專案、免授權費、免標示（本檔案為自願致謝與來源記錄）。素材於 2026-12-21 逐一下載查證授權後打包於 `client/src/assets/audio/`，不熱連結外部 URL；僅做音量正規化、循環交叉淡化與格式壓縮（MP3）。

## 背景音樂（BGM）

| 用途 | 曲名 | 作者 | 來源 | 授權 |
|---|---|---|---|---|
| 主選單 | Oriental Somber（箏／三味線／尺八） | Tozan | https://opengameart.org/content/oriental-somber | CC0 1.0 |
| 戰鬥（中國風） | Asianoriental1（箏／尺八／弦樂） | Tozan | https://opengameart.org/content/asianoriental1 | CC0 1.0 |
| 戰鬥（熱血） | Swordfight | Kistol | https://opengameart.org/content/swordfight | CC0 1.0 |
| Boss 戰 | Battle Theme A（史詩管弦） | cynicmusic | https://opengameart.org/content/battle-theme-a | CC0 1.0 |

CC0 授權全文：https://creativecommons.org/publicdomain/zero/1.0/

## 音效（SFX）

| 用途 | 素材包 | 作者 | 來源 | 授權 |
|---|---|---|---|---|
| 揮砍 | Swishes Sound Pack（swish-1、swish-7） | artisticdude | https://opengameart.org/content/swishes-sound-pack | CC0 1.0 |
| 揮砍（劍） | 20 Sword Sound Effects (Attacks and Clashes)（sword.1） | StarNinjas | https://opengameart.org/content/20-sword-sound-effects-attacks-and-clashes | CC0 1.0 |
| 命中／擊殺 | Thwack Sounds（thwack-02、thwack-05） | AntumDeluge | https://opengameart.org/content/thwack-sounds | CC0 1.0 |
| 受傷／爆炸／銅鑼／寶箱／鈴／木魚點擊／金幣 | 100 CC0 SFX（hit_01、explosion、gong_01、wooded_box_open、bell_02、wooden_01、metal_02） | rubberduck | https://opengameart.org/content/100-cc0-sfx | CC0 1.0 |

升級、進化、勝利、失敗等短旋律為 WebAudio 合成音階疊加上述 CC0 取樣（鈴／銅鑼）；取樣載入失敗時自動退回全合成音效。

## 打包檔案對照

| 打包檔案 | 原始素材 |
|---|---|
| `bgm-menu.mp3` | Oriental Somber（Tozan）前段剪輯 96 秒循環 |
| `bgm-battle.mp3` | Asianoriental1（Tozan）全曲循環 |
| `bgm-battle2.mp3` | Swordfight（Kistol）全曲循環 |
| `bgm-boss.mp3` | Battle Theme A（cynicmusic）全曲循環 |
| `sfx-slash1/2.mp3` | swish-1 / swish-7（artisticdude） |
| `sfx-slash3.mp3` | sword.1（StarNinjas） |
| `sfx-hit1/2.mp3` | thwack-02 / thwack-05（AntumDeluge） |
| `sfx-hurt.mp3` | hit_01（rubberduck） |
| `sfx-explosion.mp3` | explosion（rubberduck） |
| `sfx-gong.mp3` | gong_01（rubberduck）— Boss 登場／進化／勝利／失敗 |
| `sfx-chest.mp3` | wooded_box_open（rubberduck） |
| `sfx-bell.mp3` | bell_02（rubberduck）— 升級／寶箱／魅惑點綴 |
| `sfx-click.mp3` | wooden_01（rubberduck）— UI 點擊（木魚聲） |
| `sfx-coin.mp3` | metal_02（rubberduck）— 金幣拾取 |

升級（levelup）、進化（evolve）、勝利（victory）、失敗（defeat）為 WebAudio 合成音階旋律，疊加上述 CC0 鈴／銅鑼取樣；其餘事件（揮砍、命中、擊殺、受傷、爆炸、拾取、寶箱、Boss 登場、點擊）皆使用下載的 CC0 取樣，載入失敗時才退回合成音。
