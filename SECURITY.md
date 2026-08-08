# Security policy

## Supported version

Security fixes target the latest release on the default branch.

## Reporting

Please use GitHub's private vulnerability reporting for the repository. Do not open a public issue containing credentials, tokens, private paths, or a working exploit.

Include the affected version, reproduction steps, impact, and any proposed mitigation. Maintainers should acknowledge a report within seven days and coordinate disclosure after a fix is available.

## Security model

The server is designed for one local user and stdio MCP transport. It refuses non-loopback LM Studio URLs, does not provide authentication for remote exposure, and must not be placed behind a public listener. Mutating tools are disabled by default and are not a sandbox boundary once deliberately enabled.
