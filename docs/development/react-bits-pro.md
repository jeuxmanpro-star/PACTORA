# React Bits Pro registry setup for PACTORA

PACTORA can install licensed React Bits components through the shadcn CLI. The registry endpoints are configured in the root `components.json`; the license is deliberately not committed.

## Local setup

1. Obtain a React Bits Pro/Starter license key from the account that will install the components.
2. Create `.env.local` beside `package.json` and add:

```dotenv
REACTBITS_LICENSE_KEY=your_real_license_key
```

3. Keep `.env.local` private. Never paste the key into source files, commits, issues, pull requests, or browser-exposed `NEXT_PUBLIC_*` variables.
4. From the repository root, install the requested components in small batches:

```bash
npx shadcn@latest add @reactbits-starter/glass-coins-tw
npx shadcn@latest add @reactbits-starter/receipt-printer-tw
npx shadcn@latest add @reactbits-starter/particle-chart-tw
npx shadcn@latest add @reactbits-starter/synaptic-shift-tw
```

The installed component source is copied into the repository and can then be adapted to PACTORA. The deployed application does not need the registry key at runtime.

## PACTORA placement plan

- **Glass Coins** — restrained visual accent for Treasury, not a substitute for real account balances or transaction data.
- **Receipt Printer** — invoice/receipt preview and print interaction, populated only from persisted invoice data and existing currency/tax calculations.
- **Particle Chart** — analytics and treasury trends, driven by existing queried series; never use illustrative/demo values in a live workspace.
- **Synaptic Shift** — low-intensity background treatment for selected high-level surfaces (for example the workspace overview), not behind dense tables or forms.

## Validation gate

After installing, review each generated file and its dependencies, verify the documented props against the installed source, wire real data, then run `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build`. Check reduced-motion behavior, keyboard access, responsive layout and WebGL fallback before merging.
