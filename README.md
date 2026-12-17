<p align="center">
  <img src="src/app/icon.svg" alt="Almanac compass" width="80" height="80">
</p>

<h1 align="center">Almanac</h1>

<p align="center">A local-first desktop workspace for your job search, inbox, GitHub activity, and learning.</p>

<p align="center">
  <a href="https://almanac-website-sable.vercel.app/">Website and interactive demo</a> ·
  <a href="https://github.com/Arya-shivam/Almanac/releases/latest">Download Almanac</a> ·
  <a href="#screenshots">Screenshots</a>
</p>

<p align="center">
  <a href="https://github.com/Arya-shivam/Almanac/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/Arya-shivam/Almanac?label=release"></a>
  <a href="https://github.com/Arya-shivam/Almanac/actions/workflows/ci.yml"><img alt="CI status" src="https://github.com/Arya-shivam/Almanac/actions/workflows/ci.yml/badge.svg"></a>
  <a href="LICENSE"><img alt="AGPL-3.0 license" src="https://img.shields.io/badge/license-AGPL--3.0-blue"></a>
</p>

## What you can do

### Today

- Start with a daily briefing of recruiter replies, applications that need follow-up, upcoming interviews, and learning goals.
- Check your application pipeline and skim recent inbox, GitHub, and bookmark activity.
- Review suggested follow-ups and interview prep packs. Bulk job alerts stay out of the priority queue.

### Jobs and outreach

- Search for roles without an API key across YC companies, employer boards on Greenhouse, Ashby, and Lever, remote job feeds, and Hacker News Hiring. Include hiring posts from your saved X bookmarks.
- Filter by title and location, review your match against the requirements, and save or dismiss roles. Start an application from a result or paste a posting directly.
- Use optional search providers such as JSearch and Adzuna, or run a paid multi-source search through Monid. Review the quote before approving a Monid search. [Monid setup and costs](DEVELOPMENT.md#multi-source-opportunities-with-codex-and-monid)
- Track applications in a board or table. Review conversion rates and weekly activity in Analytics.
- Draft an outreach email from a hiring post, choose a connected Gmail sender, and track replies and follow-ups. Hiring posts can contain several email addresses and links.
- Enable the optional job agent to search on a schedule, rank new postings, and prepare drafts for review. You confirm outgoing messages and application submissions yourself.

### Signals and connected accounts

- Connect multiple Gmail accounts and group employer replies with their applications. Read the conversation, draft a response, and send it with attachments after review.
- Use Google Calendar to see upcoming interviews and suggest available times. Sync interview updates between Almanac and Google Calendar.
- Connect personal and work GitHub accounts. Review commits, open pull requests, and issues. Pin repositories and record next steps.
- Import X bookmarks through Field Theory or connect X through the desktop app. Sort saved posts into hiring leads, articles, tutorials, repositories, and tools. Browse the Tools & Repos collection and weekend picks in Signals.

### Learning

- Review study activity from a local Chrome profile, including articles, YouTube videos, and open tab snapshots.
- Save resources in the Learning Vault, track goals by topic, and use the learning digest to decide what to study next.

### Career Kit and application documents

- Import a profile from a PDF, Word document, or Markdown file. Organize your skills, experience, projects, education, publications, and references.
- Build a base resume with live previews, built-in themes, a theme editor, and PDF export. Upload an existing base resume PDF if you already have one.
- Draft resume bullets from recent GitHub commits and review them before adding them to your profile.
- Generate a tailored resume, cover letter, and application email. Almanac uses your profile as its source and flags requirements your profile doesn't cover.
- Refine documents in chat, edit sections directly, restore earlier versions, and keep private notes on each application.

### AI, storage, and privacy

- Choose a local AI provider such as Ollama or LM Studio, or connect a hosted provider. The optional Claude connector can read your profile, find roles, and save application drafts. [AI provider setup](https://github.com/AienTech/dossier/wiki/Choosing-an-AI-provider) · [Claude setup](https://github.com/AienTech/dossier/wiki/Connecting-Claude)
- Store workspace data in your own PostgreSQL database. Export or import your data and restore from backups. Connected services and AI providers receive data needed for the features you enable. [Privacy](PRIVACY.md)
- Switch between light and dark mode. Use the native desktop app or run the single-user workspace on your own server.

## Screenshots

These Almanac screens use fictional demo data. Select a screenshot to open it at full size.

[![Daily briefing with application, interview, learning, and inbox activity](site/screens/today.webp)](site/screens/today.webp)

<table>
  <tr>
    <td width="50%"><a href="site/screens/applications.webp"><img src="site/screens/applications.webp" alt="Applications grouped by hiring stage on the pipeline board"></a><br>Application pipeline</td>
    <td width="50%"><a href="site/screens/detail.webp"><img src="site/screens/detail.webp" alt="Individual application with job requirements and profile matches"></a><br>Application details</td>
  </tr>
  <tr>
    <td width="50%"><a href="site/screens/applications-analytics.webp"><img src="site/screens/applications-analytics.webp" alt="Application funnel and week-by-week activity"></a><br>Job analytics</td>
    <td width="50%"><a href="site/screens/profile.webp"><img src="site/screens/profile.webp" alt="Profile editor with section navigation and a strength meter"></a><br>Career profile</td>
  </tr>
  <tr>
    <td colspan="2" align="center"><a href="site/screens/resume.webp"><img src="site/screens/resume.webp" width="480" alt="Resume preview and theme chooser"></a><br>Base resume</td>
  </tr>
</table>

<details>
<summary>Dark mode screenshots</summary>

[![Daily briefing with application, interview, learning, and inbox activity in dark mode](site/screens/today-dark.webp)](site/screens/today-dark.webp)

Today

[![Applications grouped by hiring stage on the pipeline board in dark mode](site/screens/applications-dark.webp)](site/screens/applications-dark.webp)

Application pipeline

[![Individual application with job requirements and profile matches in dark mode](site/screens/detail-dark.webp)](site/screens/detail-dark.webp)

Application details

[![Application funnel and week-by-week activity in dark mode](site/screens/applications-analytics-dark.webp)](site/screens/applications-analytics-dark.webp)

Job analytics

[![Profile editor with section navigation and a strength meter in dark mode](site/screens/profile-dark.webp)](site/screens/profile-dark.webp)

Career profile

[![Resume preview and theme chooser in dark mode](site/screens/resume-dark.webp)](site/screens/resume-dark.webp)

Base resume

</details>

## Install Almanac

Download a Windows or macOS installer from [GitHub Releases](https://github.com/Arya-shivam/Almanac/releases/latest). Match the installer to your platform and processor. The desktop app bundles its local server and PostgreSQL database.

### Self-host with Docker

Build the production image from a fresh checkout of this repository. If you already have an installation, keep its existing secrets and set `DOSSIER_IMAGE=almanac:local` in its `.env` file. Docker Compose starts PostgreSQL and binds the app to localhost by default.

```bash
docker build --target production -t almanac:local .
(set -C
printf 'DOSSIER_IMAGE=almanac:local\nPOSTGRES_PASSWORD=%s\nDOSSIER_SECRET=%s\n' \
  "$(openssl rand -hex 24)" "$(openssl rand -base64 32)" > .env)
docker run --rm -it almanac:local hash-password
```

For a new installation, save the printed hash as `DOSSIER_PASSWORD` in `.env`. Then start the app.

```bash
docker compose -f compose.production.yml up -d
```

Open [http://localhost:3000](http://localhost:3000) and sign in with the password you chose. To run the app on your own domain, see the [upstream HTTPS and reverse proxy guide](https://github.com/AienTech/dossier/wiki#self-host-on-a-server). Run one app instance per database because the scheduler and background jobs run inside the app.

## Documentation

- [Configure built-in desktop sign-in for releases](docs/desktop-connections.md)
- [Connect Gmail and Google Calendar](https://github.com/AienTech/dossier/wiki/Connecting-Gmail-and-Calendar)
- [Back up and restore your data](https://github.com/AienTech/dossier/wiki/Backups-and-restore)
- <a name="upgrading"></a>[Upgrade an installation](https://github.com/AienTech/dossier/wiki/Upgrading)
- [Troubleshoot an installation](https://github.com/AienTech/dossier/wiki/Troubleshooting)
- [Configure environment variables](.env.example)
- [Build and test locally](DEVELOPMENT.md)
- [Report a security issue](SECURITY.md)

## Platform and language

Almanac is designed for desktop windows and laptop browsers. Each installation has a single profile and password. The interface is in English, and document templates support localized headings and dates.

## Credits and license

Almanac builds on [AienTech/dossier](https://github.com/AienTech/dossier). It is available under the [GNU Affero General Public License v3.0](LICENSE).
