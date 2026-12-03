# VEILSTRIKE v17.8.0 — user-test candidate

This is a fresh package from the latest v17.8 working tree, for user testing only. It is not a verified or deployment-ready release. The service-worker cache identifier is marked user-test. Opening index.html via file:// is unsupported; serve the extracted files on localhost or HTTPS. The offline cache needs a successful initial load before offline use.

Known outstanding issues: a mobile weapon-switch regression was observed in headless testing; one staged rural reinforcement scenario failed to engage; the requested comprehensive environment redesign and collision validation across all missions are incomplete. Reinforcement placement can still fall back to non-physical garrison sites and queues can wait for concealment. A prior complete regression run failed the mobile browser E2E. No tests or extracted-package verification were run after packaging at the user's request.

The runtime includes local assets, including the CC0 environment kit and its attribution/license files, but no complete legal review is claimed. Please report defects found during your testing.
