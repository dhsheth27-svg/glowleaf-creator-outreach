# Glowleaf Creator Outreach

Glowleaf's brand manager uploads a creator roster (Excel). The app then emails every invited creator, reads
their replies, agrees fees only within each creator's approved maximum, escalates anything that needs her
decision, and sends her one summary within two hours.

> Work in progress: see [PLAN.md](PLAN.md) for the build phases and [SPEC.md](SPEC.md) for the full spec.

## Local setup
```bash
npm install
cp .env.example .env.local   # fill in what you have; empty values degrade gracefully
npm run dev                  # http://localhost:3000
```

## Checks
```bash
npm run lint
npm run typecheck
npm test
```

`GET /api/health` shows the deployed commit and which services are configured (never secret values).
