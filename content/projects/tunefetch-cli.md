---
order: 1
title: tunefetch
description: >-
  CLI that turns a link or a song name into a tagged audio file, FLAC from
  Soulseek first.
---
**tunefetch**: a command-line tool that takes a Spotify, YouTube or SoundCloud link, or just a song name, and gives back a tagged audio file. It looks for the best copy first: FLAC from Soulseek, then MP3 320, then any MP3, and only then YouTube or SoundCloud.

**Stack:** Python · Soulseek (slskd) · yt-dlp · ffmpeg · Deezer and iTunes metadata

<video controls poster="/projects/tunefetch-cli/poster.jpg" style="width: 100%; height: auto;">
 <source src="/projects/tunefetch-cli/tunefetch-promo.mp4" type="video/mp4">
</video>

## Key Features

- **Best copy first**: FLAC from Soulseek, then MP3 320, then any MP3; YouTube or SoundCloud only when Soulseek has nothing
- **Links or names**: Spotify, YouTube and SoundCloud tracks, albums and playlists, one entry per track
- **Strict matching**: a file must match the title and the length, so the wrong edit doesn't slip in
- **Full tags**: album, cover art, ISRC, BPM and label, from Deezer and iTunes
- **Sorted library**: folders by artist, genre or download date, and a log of what was downloaded and what failed
- **Agent skill**: ships a skill so a coding agent can take links from a chat and fetch each track

## Getting Started

One line installs it on Linux or macOS and runs the setup:

```bash
curl -fsSL https://raw.githubusercontent.com/rogarmu8/tunefetch-cli/master/install.sh | sh
tunefetch-cli "RÜFÜS DU SOL - Innerbloom"
```

[View on GitHub](https://github.com/rogarmu8/tunefetch-cli)
