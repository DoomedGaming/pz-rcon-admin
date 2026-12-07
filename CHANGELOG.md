# Changelog

Notable changes to PZ RCON Admin are recorded here. The admin app and its
[telemetry companion](https://github.com/DoomedGaming/pz-rcon-admin-telemetry)
use matching version numbers and are released together.

This project follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Added pinned SFTP access for telemetry, server configuration, SandboxVars control, player account databases, and startup logs. SFTP setup requires the server's SHA-256 host-key fingerprint.
- Added a bearer-protected GTX restart bridge that checks the exact service identity, refuses while players are connected, saves before restart, and exposes fresh Project Zomboid startup-log verification afterward.
- Added a development-only signed-in survivor preview at `/?preview=survivor` for responsive interface review without a live player account.

### Changed

- Redesigned the public survivor landing page, signed-in survivor record, staff console, and bootstrap administrator entry with clearer status hierarchy, navigation, and responsive layouts.
- Replaced the login casing reminder's real username example with the generic `user` and `User` pair.

### Fixed

- Restored the survivor and staff maps on Build 42.22 with terrain from the matching game installation. Players can browse the map before their first position arrives.
- Added a world start time for servers that retain their player accounts across a wipe. Character records, map markers, and new support requests can now exclude observations from a previous world.
- Bounded SFTP connections, reads, writes, listings, and shutdowns so a stalled transfer cannot hold later telemetry or configuration polls indefinitely.
- Treated a timeout from only the GTX restart callback as an indeterminate acknowledgement that still requires lifecycle verification, while explicit provider failures continue to fail closed.

## [0.8.4] - 2026-08-09

### Added

- Added an optional read-only local map-tile root for authenticated Build 42.20 imagery, with a fixed Project Zomboid Map Project fallback when a local tile is absent.
- Added live route coverage for local tile delivery, fallback responses, cache and isolation headers, content types, upstream failures, and size limits.

### Fixed

- Restored Build 42.20 map imagery after the external image pyramid became unavailable, using versioned PNG paths that also bypass previously cached tile failures.
- Corrected map-source links and added prominent non-commercial Project Zomboid attribution for locally hosted imagery.

## [0.8.3] - 2026-08-02

### Fixed

- Bounded graceful RCON disconnects and force-closed stalled sockets so a half-closed server connection cannot block later dashboard polls.
- Destroyed sockets whose initial connection exceeds the deadline instead of leaving detached connection attempts behind.

## [0.8.2] - 2026-08-01

### Added

- Added live HTTP route coverage and a required test/typecheck gate before container publication.
- Added optional reverse-proxy trust configuration so login rate limits can use the real client address.

### Fixed

- Prevented repeated dashboard-state corruption from overwriting an earlier recovery copy.
- Added bounded RCON connection attempts and socket-error handling so unreachable servers do not stall or crash the dashboard.
- Retried server configuration imports after callback failures, rejected malformed secure-configuration JSON clearly, and hardened cookie parsing and command argument substitution.
- Prevented stale background responses from replacing newer UI state, handled expired sessions and startup failures, and kept reply drafts separate between support requests.

### Changed

- Split the HTTP application from process startup for direct route testing and consolidated shared client and bounded-download helpers.
- Reduced the production container to runtime dependencies and enabled stricter server TypeScript checks.

## [0.8.1] - 2026-08-01

### Added

- Added an Admin-only, exact-confirmation control for removing offline survivors from local dashboard history without changing their Project Zomboid account, whitelist entry, save data, support requests, or audit history.

### Fixed

- Preserved distinct case-sensitive Project Zomboid identities across login, survivor history, telemetry, dashboard roles, themes, maps, support requests, and player-targeted commands.

### Changed

- Added a login-page reminder that username casing matters.

## [0.8.0] - 2026-08-01

### Added

- Display the authoritative Project Zomboid server build reported by the telemetry companion in the dashboard's Server Profile.
- Select the official Build 42.19 or Build 42.20 stable top-view map from that reported server build, with version-separated tile caching and no incorrect fallback for missing or unsupported versions.

## [0.7.5] - 2026-08-01

### Added

- Added authoritative God Mode, Invisible, No Clip, and Ghost Mode telemetry with true enable/disable controls instead of browser-local guesses.
- Added server-reported built-in and custom in-game role assignment, voice blocking/restoration, map-symbol clearing, and live rain/storm controls.
- Added searchable, typed, acknowledged live SandboxVars editing that validates through Project Zomboid, persists the server file, and avoids a server restart.

### Changed

- Expanded the telemetry companion contract to include player abilities and the current server role list.

## [0.7.4] - 2026-07-29

### Fixed

- Migrated the telemetry snapshot from the unsupported `players.json` filename to JSON content in `players.txt`, including automatic compatibility for the former dashboard setting.
- Corrected survivor-to-survivor fallback RCON from `teleport` to Build 42's two-player `teleportplayer` command.
- Validated horde, item, and vehicle inputs and now surface known Project Zomboid rejection replies instead of recording false success.
- Preserved quotes and enforced the documented length limit in raw RCON commands, and display the actual graphical command in console history.

## [0.7.3] - 2026-07-29

### Fixed

- Zombie removal now requires and validates the Build 42 RCON center and radius arguments instead of sending the bare command that reports success without removing zombies.
- The World Director can copy an online survivor's telemetry position into the zombie-removal coordinates and preserves reanimated player corpses.

## [0.7.2] - 2026-07-28

### Added

- Discord request notifications now include a clearly labeled excerpt of the original request details for context.

## [0.7.1] - 2026-07-28

### Added

- Discord Request Center notifications now link directly to the matching `/mod` request dialog.
- Request Center fields now show their minimum lengths, live character progress, and when each requirement is met.

## [0.7.0] - 2026-07-28

### Added

- Added encrypted Discord channel webhook configuration for focused moderator notifications.
- Added Discord notifications for new Request Center activity, staff request actions, and successful kick, ban, or whitelist-removal actions.

### Security

- Discord notifications are emitted only from moderation workflows rather than the general audit store, suppress all mentions, sanitize user-controlled text, and never return the webhook secret to the browser.

## [0.6.1] - 2026-07-28

### Added

- Added `/mod` as the normal shared Moderator/Admin console route while keeping `/admin` as an unlinked bootstrap and break-glass entry.

### Changed

- Staff logout now returns to the player portal instead of exposing the bootstrap password form.
- Kick, ban, and whitelist removal now require a reason in both the interface and API, with the reason retained in administrator audit history.

## [0.6.0] - 2026-07-28

### Changed

- Restricted the Audit log navigation, recent-activity summary, and audit API to administrators.

## [0.5.3] - 2026-07-28

### Fixed

- Added separate RCON polling controls to first-run setup and Admin Configuration, and clarified the RCON and telemetry polling labels.

## [0.5.2] - 2026-07-22

### Fixed

- The setup and Configuration forms now default telemetry FTP polling to five seconds and allow the five-second minimum used by the dashboard and telemetry exporter.

## [0.5.1] - 2026-07-22

### Fixed

- Survivor-to-survivor teleports now use a telemetry position no older than 15 seconds and the reliable coordinate command when available, and surface rejected teleport replies instead of reporting false success.

### Changed

- Reduced the telemetry exporter and dashboard polling interval to 5 seconds, while moving configuration-file FTP polling to its own 60-second default interval.

## [0.5.0] - 2026-07-18

### Added

- Added a public project landing page and complete setup documentation deployed through GitHub Pages.
- Added automatic FTP/FTPS polling for `servertest.ini` and `SandboxVars.lua`, including live in-memory refresh when server settings or mod lists change.

### Fixed

- Corrected the Docker environment example to use the renamed `PZRconAdminTelemetry` snapshot path and describe both supported telemetry installation variants.

## [0.4.0] - 2026-07-18

### Added

- The player portal map now follows the signed-in survivor when a telemetry update reports new coordinates. The administrator map still preserves its manually panned position.
- Added this changelog so operators can review changes before upgrading.

## [0.3.0] - 2026-07-18

### Changed

- Renamed the telemetry companion and its paths from `DoomedTelemetry` to `PZRconAdminTelemetry`.
- Documented separate direct-install and Steam Workshop telemetry packages.
- Added lockstep release metadata and validation for the admin and telemetry repositories.

## [0.2.0] - 2026-07-18

### Added

- Added an encrypted in-app Configuration page for updating RCON, telemetry, player sign-in, file-access, and community settings after first-run setup.
- Added automatic process exit after configuration changes so Docker or a service manager can restart the app with the new settings.

## [0.1.2] - 2026-07-18

### Fixed

- Allowed a new instance to serve its token-protected first-run setup flow on a configured network binding.

## [0.1.1] - 2026-07-18

### Fixed

- Corrected the GitHub Container Registry workflow's image build platform.

[Unreleased]: https://github.com/DoomedGaming/pz-rcon-admin/compare/v0.8.4...HEAD
[0.8.4]: https://github.com/DoomedGaming/pz-rcon-admin/compare/v0.8.3...v0.8.4
[0.8.3]: https://github.com/DoomedGaming/pz-rcon-admin/compare/v0.8.2...v0.8.3
[0.8.2]: https://github.com/DoomedGaming/pz-rcon-admin/compare/v0.8.1...v0.8.2
[0.8.1]: https://github.com/DoomedGaming/pz-rcon-admin/compare/v0.8.0...v0.8.1
[0.8.0]: https://github.com/DoomedGaming/pz-rcon-admin/compare/v0.7.5...v0.8.0
[0.7.5]: https://github.com/DoomedGaming/pz-rcon-admin/compare/v0.7.4...v0.7.5
[0.7.4]: https://github.com/DoomedGaming/pz-rcon-admin/compare/v0.7.3...v0.7.4
[0.7.3]: https://github.com/DoomedGaming/pz-rcon-admin/compare/v0.7.2...v0.7.3
[0.7.2]: https://github.com/DoomedGaming/pz-rcon-admin/compare/v0.7.1...v0.7.2
[0.7.1]: https://github.com/DoomedGaming/pz-rcon-admin/compare/v0.7.0...v0.7.1
[0.7.0]: https://github.com/DoomedGaming/pz-rcon-admin/compare/v0.6.1...v0.7.0
[0.6.1]: https://github.com/DoomedGaming/pz-rcon-admin/compare/v0.6.0...v0.6.1
[0.6.0]: https://github.com/DoomedGaming/pz-rcon-admin/compare/v0.5.3...v0.6.0
[0.5.3]: https://github.com/DoomedGaming/pz-rcon-admin/compare/v0.5.2...v0.5.3
[0.5.2]: https://github.com/DoomedGaming/pz-rcon-admin/compare/v0.5.1...v0.5.2
[0.5.1]: https://github.com/DoomedGaming/pz-rcon-admin/compare/v0.5.0...v0.5.1
[0.5.0]: https://github.com/DoomedGaming/pz-rcon-admin/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/DoomedGaming/pz-rcon-admin/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/DoomedGaming/pz-rcon-admin/releases/tag/v0.3.0
[0.2.0]: https://github.com/DoomedGaming/pz-rcon-admin/releases/tag/v0.2.0
[0.1.2]: https://github.com/DoomedGaming/pz-rcon-admin/releases/tag/v0.1.2
[0.1.1]: https://github.com/DoomedGaming/pz-rcon-admin/releases/tag/v0.1.1
