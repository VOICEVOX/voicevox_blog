# トップページの紹介動画を録画するツール

このツールは、AI がソースコードを読み書きして保守することを前提に作られています。
人間が書くことは禁止されています。修正は AI に依頼してください。

## ローカルで録画する

録画ツールは Linux x64 専用です。
以下のコマンドをリポジトリのルートで実行します。

```bash
pnpm install

# Chromium の動作に必要なライブラリが不足している場合
# pnpm exec playwright install-deps chromium

# 録画用の Chromium をインストール
pnpm run generateMovie install-browser

# 紹介動画を録画
pnpm run generateMovie record
```

`record` は VOICEVOX ENGINE とブラウザー版エディターを自動で準備し、録画中だけ起動します。
`src/pages/talk/` の動画 `landing.mp4` とサムネイル `landing-movie-thumb.png` が更新されます。

## クレジット

- VOICEVOX:ブイブイ・コバコ
- VOICEVOX:四国めたん
