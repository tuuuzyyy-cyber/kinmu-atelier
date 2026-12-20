# 勤務のアトリエ

希望休と配置ルールから、ブラウザー内で勤務表を自動作成します。

[GitHub Pagesで開く](https://tuuuzyyy-cyber.github.io/kinmu-atelier/)

このGitHub Pages版は、Sitesの「勤務表検証｜一般公開版」（2026年12月20日更新、6076739）を元にしています。

編集用のソースコードは `source/` にあります。GitHub Pagesは `main` のルートからビルド済みファイルを配信します。

## ビルド

Node.js 22.13以降を使います。

```sh
cd source
npm ci
npm run build
npm run preview
```

公開内容を更新するときは、`source/dist/` の中身をリポジトリのルートに反映し、差し替え済みの旧 `assets/` ファイルを取り除いてからコミットします。

実名入りの勤務表やバックアップは、公開リポジトリへ追加しないでください。
