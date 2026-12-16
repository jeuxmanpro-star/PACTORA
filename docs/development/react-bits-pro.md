# React Bits Pro setup

PACTORA uses the official React Bits Pro shadcn registries for licensed components.

## Secret handling

Add the license key as a GitHub Actions repository secret named `REACTBITS_LICENSE_KEY`:

1. Open the PACTORA repository settings.
2. Open **Secrets and variables → Actions**.
3. Create a repository secret named `REACTBITS_LICENSE_KEY`.
4. Paste the key into GitHub's secret-value field and save it.

Never commit the real key, put it in a `NEXT_PUBLIC_*` variable, or paste it into source files or pull-request comments. For local installation, put it in the ignored `.env.local` file beside `package.json`.

The root `components.json` registers both official React Bits Pro endpoints and reads the key from the environment.

## Install Receipt Printer

After the secret exists, the workflow definition must also be present on the repository's default branch before GitHub exposes its `workflow_dispatch` trigger. This PR is intentionally stacked and unmerged, so the workflow will not be runnable from the Actions tab yet.

Once this setup reaches the default branch:

1. Open **Actions → Install React Bits Receipt Printer**.
2. Select branch `feature/pactora-reactbits-receipt-printer-v1`.
3. Select **Run workflow**.

The workflow runs the official command:

```bash
npx shadcn@latest add @reactbits-starter/receipt-printer-tw
```

It commits the downloaded component source and registry dependencies to this feature branch. It does not merge or deploy anything.

## PACTORA integration

The component is intended for the sales-document receipt/print experience. The product integration must use the actual installed source and its documented API; do not replace the licensed component with a lookalike implementation.

The requested baseline usage is:

```tsx
<ReceiptPrinter />
```

The component's documented default autoplay and tear interaction should be reviewed in the final invoice/receipt flow before enabling it for real customer documents.
