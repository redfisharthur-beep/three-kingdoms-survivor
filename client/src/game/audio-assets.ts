// 音訊素材 URL 註冊表 — MP3 打包於 client/src/assets/audio/（CC0，見 CREDITS.md）。
//
// Cloudflare 部署注意：GitHub repo 目前沒有這 16 個 MP3（二進位檔無法經
// 連結推送）。scripts/build-cf.ts 建置前會檢查檔案是否存在，缺檔時把本檔
// 暫時改寫成對應項目為 null 的版本再打包、建置後還原，因此缺 MP3 時
// 遊戲照常可玩（BGM 靜默、音效退回 WebAudio 合成音），不會建置失敗。
// 日後把 MP3 上傳到 repo 的 client/src/assets/audio/ 後，音樂自動恢復。
import bgmMenuUrl from "../assets/audio/bgm-menu.mp3";
import bgmBattleUrl from "../assets/audio/bgm-battle.mp3";
import bgmBattle2Url from "../assets/audio/bgm-battle2.mp3";
import bgmBossUrl from "../assets/audio/bgm-boss.mp3";
import sfxSlash1Url from "../assets/audio/sfx-slash1.mp3";
import sfxSlash2Url from "../assets/audio/sfx-slash2.mp3";
import sfxSlash3Url from "../assets/audio/sfx-slash3.mp3";
import sfxHit1Url from "../assets/audio/sfx-hit1.mp3";
import sfxHit2Url from "../assets/audio/sfx-hit2.mp3";
import sfxHurtUrl from "../assets/audio/sfx-hurt.mp3";
import sfxExplosionUrl from "../assets/audio/sfx-explosion.mp3";
import sfxGongUrl from "../assets/audio/sfx-gong.mp3";
import sfxChestUrl from "../assets/audio/sfx-chest.mp3";
import sfxBellUrl from "../assets/audio/sfx-bell.mp3";
import sfxClickUrl from "../assets/audio/sfx-click.mp3";
import sfxCoinUrl from "../assets/audio/sfx-coin.mp3";

/** key = 素材名（對應 assets/audio/<key>.mp3）；null = 該檔案缺失，靜默略過。 */
export const AUDIO_URLS: Record<string, string | null> = {
  "bgm-menu": bgmMenuUrl,
  "bgm-battle": bgmBattleUrl,
  "bgm-battle2": bgmBattle2Url,
  "bgm-boss": bgmBossUrl,
  "sfx-slash1": sfxSlash1Url,
  "sfx-slash2": sfxSlash2Url,
  "sfx-slash3": sfxSlash3Url,
  "sfx-hit1": sfxHit1Url,
  "sfx-hit2": sfxHit2Url,
  "sfx-hurt": sfxHurtUrl,
  "sfx-explosion": sfxExplosionUrl,
  "sfx-gong": sfxGongUrl,
  "sfx-chest": sfxChestUrl,
  "sfx-bell": sfxBellUrl,
  "sfx-click": sfxClickUrl,
  "sfx-coin": sfxCoinUrl,
};
