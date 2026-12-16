# Receipt printer implementation

PACTORA currently uses a native, project-owned React receipt printer component in the sales-document detail experience.

## Why this is not the React Bits Pro package

The React Bits Pro `@reactbits-starter/receipt-printer-tw` registry requires a valid paid license key. PACTORA does not have one, so the project does not attempt to access the protected registry or vendor source.

## Current PACTORA implementation

- `src/app/app/[organizationId]/documents/receipt-printer.tsx`
- `src/app/app/[organizationId]/documents/receipt-printer.module.css`

The component receives the actual sales document number, issue date, organization name, line items, subtotal, taxes and total from the authenticated document detail page. It provides an animated thermal-paper preview, a print action and a tear-off interaction.

The implementation is original project code. It does not copy React Bits Pro source and does not require a third-party license key.

## Printing limitation

The component presents an interactive receipt preview. Printing is delegated to the browser's print dialog; direct ESC/POS hardware printing is a separate integration and is not claimed here.
