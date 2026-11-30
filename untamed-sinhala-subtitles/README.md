# Untamed Sinhala Subtitles

A static website for downloading Sinhala (සිංහල) subtitles for the series **Untamed**. Episode information lives in `data/episodes.json`. Subtitle files live in `subtitles/`. There is no backend, database, account system, or build step.

The page lists the six released Season 1 episodes by their published titles. No subtitle is marked available, because this project does not include subtitle files. A download starts only when an episode is marked available and the `.srt` file is present.

## Project structure

```
untamed-sinhala-subtitles/
├── index.html
├── css/
│   └── style.css
├── js/
│   └── app.js
├── data/
│   └── episodes.json
├── subtitles/
│   └── season-01/
├── assets/
│   └── images/
└── README.md
```

## Add a Sinhala subtitle

1. Save the subtitle as UTF-8. The file should use the `.srt` extension. UTF-8 lets Sinhala characters display correctly. If a player shows the wrong characters, re-save the same file as UTF-8 with BOM.
2. Name it with two digits, for example `episode-01.srt`.
3. Place it in the matching season folder, for example `subtitles/season-01/episode-01.srt`.
4. In `data/episodes.json`, update that episode:

```json
{
  "season": 1,
  "episode": 1,
  "title": "A Celestial Event",
  "language": "Sinhala",
  "format": "SRT",
  "available": true,
  "filePath": "subtitles/season-01/episode-01.srt",
  "updated": "2026-11-30"
}
```

5. Publish the site again.

Leave `"available": false` and `"filePath": null` until the file is in the folder. The Download button then tells the visitor the subtitle is not ready. If metadata says the file exists but the file is missing, the page reports that the file could not be found and does not offer a broken link.

`updated` is a `YYYY-MM-DD` date. The homepage uses it to show the latest available subtitle. Leave it `null` while the subtitle is still coming soon.

Accepted file paths look like `subtitles/season-01/episode-01.srt`. Season and episode numbers in the file name are two digits.

## Add an episode or season

Copy an object in `data/episodes.json` and change `season`, `episode`, and `title`. For a new season, create a folder such as `subtitles/season-02/` and point `filePath` there once the file exists. The page groups episodes by the `season` value.

Only list a title you actually have. Remove `title` or set it to an empty string if you do not want one shown.

## Preview locally

Opening `index.html` directly from the file system blocks the browser from reading `episodes.json`. Serve the folder over HTTP instead.

```bash
cd untamed-sinhala-subtitles
python -m http.server 8080
```

Then open `http://localhost:8080`.

## Deploy on Cloudflare Pages

This site is plain HTML, CSS, JavaScript, and JSON. Cloudflare Pages does not need a build.

If the repository root is this folder:

- Framework preset: None
- Build command: leave empty
- Build output directory: `/`

If this folder sits inside a larger repository, set the Pages root directory to `untamed-sinhala-subtitles`, leave the build command empty, and set the build output directory to `/`.

You can also create a project with Direct Upload and upload the contents of this folder. After changing metadata or adding an `.srt` file, upload again or push to the connected branch.

## Static hosting limitations

- A download counter is omitted. Without a backend, a counter in the browser would only record that one visitor's own clicks, so it would not be an accurate total.
- The episode list is a public JSON file. There is no admin page. Updates are made by editing the file and publishing again.
- The browser checks that a subtitle file exists when someone clicks Download. The site cannot know a file is missing before that request.
- Paths are relative, so the site works on Cloudflare Pages when this folder is the published root.
