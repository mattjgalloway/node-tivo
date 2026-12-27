# node-tivo

- Use Conventional Commits. Keep tests and agent guidance in separate commits.
- Run `npm test` with Node.js 18+ and loopback TCP available. No TiVo is required.
- Preserve the responses-first callback used by Homebridge and the control server.
- Use `test/simulator.js` for protocol tests. Distinguish simulated behaviour from hardware verification.
