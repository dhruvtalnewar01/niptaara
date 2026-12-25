import fs from "node:fs";
import path from "node:path";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";

interface SampleLineItem {
  description: string;
  amountInr: string;
}

interface SampleMetadataField {
  label: string;
  value: string;
}

interface SamplePdfSpec {
  fileName: string;
  bannerTitle: string;
  bannerSubtitle: string;
  providerName: string;
  providerAddress: string;
  badgeText: string;
  metadata: SampleMetadataField[];
  headlineAmountLabel: string;
  headlineAmountValue: string;
  lineItems: SampleLineItem[];
  summaryNotes: string[];
  escalationHeading: string;
  escalationLines: string[];
  regulatoryNote: string;
}

const PAGE_WIDTH = 595.28; // A4 width in pt
const PAGE_HEIGHT = 841.89; // A4 height in pt
const MARGIN_X = 44;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_X * 2;

const COLOR_INK = rgb(0.06, 0.09, 0.16);
const COLOR_MUTED = rgb(0.28, 0.34, 0.43);
const COLOR_ACCENT = rgb(0.06, 0.30, 0.51);
const COLOR_SURFACE = rgb(0.97, 0.98, 0.99);
const COLOR_BORDER = rgb(0.84, 0.87, 0.91);
const COLOR_HIGHLIGHT_BG = rgb(0.94, 0.96, 0.99);
const COLOR_WHITE = rgb(1, 1, 1);

function wrapText(text: string, font: PDFFont, fontSize: number, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function drawRightAlignedText(
  page: PDFPage,
  text: string,
  rightX: number,
  y: number,
  font: PDFFont,
  size: number,
  color = COLOR_INK
): void {
  const width = font.widthOfTextAtSize(text, size);
  page.drawText(text, {
    x: rightX - width,
    y,
    size,
    font,
    color,
  });
}

async function buildSamplePdf(spec: SamplePdfSpec): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(`${spec.providerName} - ${spec.bannerTitle}`);
  pdfDoc.setCreator("Niptaara Test Document Generator");
  pdfDoc.setSubject(spec.bannerSubtitle);

  const page = pdfDoc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontMono = await pdfDoc.embedFont(StandardFonts.Courier);

  let cursorY = PAGE_HEIGHT - 44;

  // Top Header Band
  const headerHeight = 76;
  page.drawRectangle({
    x: MARGIN_X,
    y: cursorY - headerHeight,
    width: CONTENT_WIDTH,
    height: headerHeight,
    color: COLOR_ACCENT,
  });

  page.drawText(spec.providerName, {
    x: MARGIN_X + 16,
    y: cursorY - 26,
    size: 14,
    font: fontBold,
    color: COLOR_WHITE,
  });

  page.drawText(spec.bannerTitle, {
    x: MARGIN_X + 16,
    y: cursorY - 44,
    size: 10.5,
    font: fontBold,
    color: rgb(0.86, 0.92, 0.98),
  });

  page.drawText(spec.providerAddress, {
    x: MARGIN_X + 16,
    y: cursorY - 60,
    size: 8.5,
    font: fontRegular,
    color: rgb(0.82, 0.89, 0.96),
  });

  // Redacted Test Badge on Right
  const badgeW = fontBold.widthOfTextAtSize(spec.badgeText, 8) + 16;
  page.drawRectangle({
    x: MARGIN_X + CONTENT_WIDTH - badgeW - 14,
    y: cursorY - 30,
    width: badgeW,
    height: 18,
    color: COLOR_WHITE,
  });
  page.drawText(spec.badgeText, {
    x: MARGIN_X + CONTENT_WIDTH - badgeW - 6,
    y: cursorY - 24,
    size: 8,
    font: fontBold,
    color: COLOR_ACCENT,
  });

  cursorY -= headerHeight + 14;

  // Document Subtitle Strip
  page.drawText(spec.bannerSubtitle, {
    x: MARGIN_X,
    y: cursorY,
    size: 9.5,
    font: fontBold,
    color: COLOR_MUTED,
  });
  cursorY -= 14;

  // Metadata Box (2-column grid)
  const rows = Math.ceil(spec.metadata.length / 2);
  const metaRowHeight = 28;
  const metaBoxHeight = rows * metaRowHeight + 14;

  page.drawRectangle({
    x: MARGIN_X,
    y: cursorY - metaBoxHeight,
    width: CONTENT_WIDTH,
    height: metaBoxHeight,
    color: COLOR_SURFACE,
    borderColor: COLOR_BORDER,
    borderWidth: 1,
  });

  const colWidth = CONTENT_WIDTH / 2;
  spec.metadata.forEach((item, index) => {
    const col = index % 2;
    const row = Math.floor(index / 2);
    const cellX = MARGIN_X + col * colWidth + 14;
    const cellY = cursorY - 18 - row * metaRowHeight;

    page.drawText(item.label.toUpperCase(), {
      x: cellX,
      y: cellY,
      size: 7.5,
      font: fontBold,
      color: COLOR_MUTED,
    });
    page.drawText(item.value, {
      x: cellX,
      y: cellY - 11,
      size: 9.5,
      font: fontMono,
      color: COLOR_INK,
    });
  });

  cursorY -= metaBoxHeight + 16;

  // Headline Total Amount Callout
  const calloutHeight = 42;
  page.drawRectangle({
    x: MARGIN_X,
    y: cursorY - calloutHeight,
    width: CONTENT_WIDTH,
    height: calloutHeight,
    color: COLOR_HIGHLIGHT_BG,
    borderColor: COLOR_ACCENT,
    borderWidth: 1,
  });

  page.drawText(spec.headlineAmountLabel, {
    x: MARGIN_X + 14,
    y: cursorY - 25,
    size: 10.5,
    font: fontBold,
    color: COLOR_INK,
  });
  drawRightAlignedText(
    page,
    spec.headlineAmountValue,
    MARGIN_X + CONTENT_WIDTH - 14,
    cursorY - 26,
    fontBold,
    13,
    COLOR_ACCENT
  );

  cursorY -= calloutHeight + 18;

  // Itemized Table Header
  page.drawText("ITEMIZED BREAKDOWN OF CHARGES / CLAIM COMPONENTS", {
    x: MARGIN_X,
    y: cursorY,
    size: 9,
    font: fontBold,
    color: COLOR_INK,
  });
  cursorY -= 8;

  const tableHeaderH = 24;
  page.drawRectangle({
    x: MARGIN_X,
    y: cursorY - tableHeaderH,
    width: CONTENT_WIDTH,
    height: tableHeaderH,
    color: COLOR_ACCENT,
  });
  page.drawText("Line Item Description", {
    x: MARGIN_X + 12,
    y: cursorY - 15,
    size: 9,
    font: fontBold,
    color: COLOR_WHITE,
  });
  drawRightAlignedText(
    page,
    "Amount (INR)",
    MARGIN_X + CONTENT_WIDTH - 12,
    cursorY - 15,
    fontBold,
    9,
    COLOR_WHITE
  );
  cursorY -= tableHeaderH;

  // Line Item Rows
  const descMaxWidth = CONTENT_WIDTH - 135;
  for (let i = 0; i < spec.lineItems.length; i += 1) {
    const item = spec.lineItems[i];
    const wrappedDesc = wrapText(item.description, fontRegular, 9.2, descMaxWidth);
    const rowH = Math.max(26, wrappedDesc.length * 13 + 12);

    page.drawRectangle({
      x: MARGIN_X,
      y: cursorY - rowH,
      width: CONTENT_WIDTH,
      height: rowH,
      color: i % 2 === 0 ? COLOR_WHITE : COLOR_SURFACE,
      borderColor: COLOR_BORDER,
      borderWidth: 0.75,
    });

    wrappedDesc.forEach((line, lineIdx) => {
      page.drawText(line, {
        x: MARGIN_X + 12,
        y: cursorY - 15 - lineIdx * 12.5,
        size: 9.2,
        font: fontRegular,
        color: COLOR_INK,
      });
    });

    drawRightAlignedText(
      page,
      item.amountInr,
      MARGIN_X + CONTENT_WIDTH - 12,
      cursorY - 15,
      fontMono,
      9.5,
      COLOR_INK
    );

    cursorY -= rowH;
  }

  // Table Total Footer Row
  const totalRowH = 26;
  page.drawRectangle({
    x: MARGIN_X,
    y: cursorY - totalRowH,
    width: CONTENT_WIDTH,
    height: totalRowH,
    color: COLOR_HIGHLIGHT_BG,
    borderColor: COLOR_BORDER,
    borderWidth: 1,
  });
  page.drawText(spec.headlineAmountLabel, {
    x: MARGIN_X + 12,
    y: cursorY - 17,
    size: 9.5,
    font: fontBold,
    color: COLOR_INK,
  });
  drawRightAlignedText(
    page,
    spec.headlineAmountValue,
    MARGIN_X + CONTENT_WIDTH - 12,
    cursorY - 17,
    fontBold,
    10,
    COLOR_ACCENT
  );
  cursorY -= totalRowH + 18;

  // Summary / Remarks Box
  if (spec.summaryNotes.length > 0) {
    const wrappedNotes: string[] = [];
    for (const note of spec.summaryNotes) {
      wrappedNotes.push(...wrapText(note, fontRegular, 8.8, CONTENT_WIDTH - 24));
    }
    const notesH = wrappedNotes.length * 12.5 + 28;

    page.drawRectangle({
      x: MARGIN_X,
      y: cursorY - notesH,
      width: CONTENT_WIDTH,
      height: notesH,
      color: COLOR_SURFACE,
      borderColor: COLOR_BORDER,
      borderWidth: 1,
    });
    page.drawText("BILLING / CLAIM REMARKS", {
      x: MARGIN_X + 12,
      y: cursorY - 15,
      size: 8.5,
      font: fontBold,
      color: COLOR_ACCENT,
    });
    wrappedNotes.forEach((line, idx) => {
      page.drawText(line, {
        x: MARGIN_X + 12,
        y: cursorY - 29 - idx * 12.5,
        size: 8.8,
        font: fontRegular,
        color: COLOR_INK,
      });
    });

    cursorY -= notesH + 16;
  }

  // Escalation Contacts Box
  const escWrapped: string[] = [];
  for (const line of spec.escalationLines) {
    escWrapped.push(...wrapText(line, fontMono, 8.5, CONTENT_WIDTH - 24));
  }
  const escBoxH = escWrapped.length * 12.5 + 28;

  page.drawRectangle({
    x: MARGIN_X,
    y: cursorY - escBoxH,
    width: CONTENT_WIDTH,
    height: escBoxH,
    color: COLOR_WHITE,
    borderColor: COLOR_BORDER,
    borderWidth: 1,
  });
  page.drawText(spec.escalationHeading, {
    x: MARGIN_X + 12,
    y: cursorY - 15,
    size: 8.5,
    font: fontBold,
    color: COLOR_INK,
  });
  escWrapped.forEach((line, idx) => {
    page.drawText(line, {
      x: MARGIN_X + 12,
      y: cursorY - 29 - idx * 12.5,
      size: 8.5,
      font: fontMono,
      color: COLOR_MUTED,
    });
  });

  cursorY -= escBoxH + 16;

  // Regulatory Footer Notice
  const regLines = wrapText(spec.regulatoryNote, fontRegular, 8, CONTENT_WIDTH);
  regLines.forEach((line, idx) => {
    page.drawText(line, {
      x: MARGIN_X,
      y: cursorY - idx * 11,
      size: 8,
      font: fontRegular,
      color: COLOR_MUTED,
    });
  });

  return pdfDoc.save();
}

const SAMPLE_SPECS: SamplePdfSpec[] = [
  {
    fileName: "sample-telecom-bill.pdf",
    bannerTitle: "TAX INVOICE - POSTPAID & BROADBAND BILLING STATEMENT",
    bannerSubtitle: "Redacted Sample Indian Telecom Dispute Document (For Pipeline Verification)",
    providerName: "Bharti Airtel Limited (Airtel Postpaid)",
    providerAddress: "Plot No. 16, Udyog Vihar Phase IV, Gurugram, Haryana - 122015 | GSTIN: 07AAACB2894G1Z0",
    badgeText: "TEST DOCUMENT",
    metadata: [
      { label: "Customer Name", value: "Rohan Kulkarni" },
      { label: "Account / Subscriber ID", value: "AIR-POST-9820411782" },
      { label: "Invoice Number", value: "INV-MH-2026-0847291" },
      { label: "Billing Period", value: "01 Nov 2026 to 30 Nov 2026" },
      { label: "Payment Due Date", value: "2026-12-20" },
      { label: "Registered Circle", value: "Maharashtra & Goa (Postpaid)" },
    ],
    headlineAmountLabel: "Total Billed Amount Payable (INR)",
    headlineAmountValue: "Rs. 4,299.00",
    lineItems: [
      {
        description: "Airtel Infinity Postpaid 999 Monthly Plan Rental (Voice + 100 GB Data)",
        amountInr: "Rs. 999.00",
      },
      {
        description: "International Roaming Pay-Per-Use & IR-2999-EU Pack (Auto-Activated)",
        amountInr: "Rs. 2,400.00",
      },
      {
        description: "Third-Party Caller Tune & OTT VAS Bundle (Code: VAS-245)",
        amountInr: "Rs. 244.07",
      },
      {
        description: "CGST (9%) + SGST (9%) on Taxable Value of Rs. 3,643.07",
        amountInr: "Rs. 655.93",
      },
    ],
    summaryNotes: [
      "Dispute Note: Subscriber reported no international travel during November 2026 and no double-consent OTP for VAS-245 or International Roaming pack activation.",
      "Undisputed plan rental plus applicable GST is Rs. 1,178.82; disputed unconsented roaming and VAS charges total Rs. 3,120.18 (inclusive of GST).",
    ],
    escalationHeading: "STATUTORY GRIEVANCE & NODAL ESCALATION CONTACTS (TRAI TCCRR 2012)",
    escalationLines: [
      "Complaint Centre: 121 / 198 | Email: customercare@airtel.example.in",
      "Nodal Officer (West Circle): nodal.west@airtel.example.in (Ack: 3 days | Resolution: 10 days)",
      "Appellate Authority: appellate.west@airtel.example.in (Appeal Decision SLA: 39 days)",
    ],
    regulatoryNote:
      "Statutory Notice: Under TRAI Telecom Consumers Complaint Redressal Regulations, 2012 and VAS Double Consent Directions, telecom service providers must furnish consent logs and cannot disconnect service for disputed amounts while a registered billing complaint is pending.",
  },
  {
    fileName: "sample-insurance-query.pdf",
    bannerTitle: "HEALTH INSURANCE INTERIM REIMBURSEMENT QUERY LETTER",
    bannerSubtitle: "Redacted Sample Indian Health Insurance Query (Missing Claim ID & Response Deadline)",
    providerName: "Star Health and Allied Insurance Co. Ltd.",
    providerAddress: "No. 1, New Tank Street, Valluvar Kottam High Road, Chennai - 600034 | IRDAI Reg. 129",
    badgeText: "TEST DOCUMENT",
    metadata: [
      { label: "Policyholder / Patient", value: "Priya Nair" },
      { label: "Policy Number", value: "SH-MED-2026-4419082" },
      { label: "Claim Registration Status", value: "Interim Scrutiny (Claim Ref Pending)" },
      { label: "Policy Coverage Period", value: "15 Jan 2026 to 14 Jan 2027" },
      { label: "Response Deadline", value: "To be notified upon allotment" },
      { label: "Hospitalization Dates", value: "12 Nov 2026 to 16 Nov 2026" },
    ],
    headlineAmountLabel: "Total Claimed Hospitalization Amount (INR)",
    headlineAmountValue: "Rs. 48,500.00",
    lineItems: [
      {
        description: "In-Patient Room Rent, ICU & Nursing Charges (4 Days, General Medical Ward)",
        amountInr: "Rs. 16,000.00",
      },
      {
        description: "Surgeon, Anaesthetist & Operating Theatre Procedure Charges",
        amountInr: "Rs. 18,200.00",
      },
      {
        description: "Disallowed Surgical Consumables, PPE & Sterile Dressing Kits (Proposed Deduction)",
        amountInr: "Rs. 14,300.00",
      },
    ],
    summaryNotes: [
      "TPA Interim Query: Out of Total Claimed Amount of Rs. 48,500.00, the TPA proposes approving Rs. 34,200.00 and disallowing Rs. 14,300.00 as alleged non-medical consumables without citing Annexure I item codes or assigning a final claim reference number.",
      "Action Required: Submit itemized hospital pharmacy breakup, treating surgeon certificate, and confirm missing claim reference details.",
    ],
    escalationHeading: "GRIEVANCE REDRESSAL OFFICER & OMBUDSMAN CONTACTS (IRDAI PPHI 2017)",
    escalationLines: [
      "Claims Grievance Desk: grievance.claims@starhealth.example.in",
      "Grievance Redressal Officer (GRO): gro.mumbai@starhealth.example.in (15-day SLA)",
      "IRDAI Bima Bharosa Portal: bimabharosa.irdai.gov.in | Toll-Free: 155255",
    ],
    regulatoryNote:
      "Statutory Notice: Under IRDAI (Protection of Policyholders' Interests) Regulations, 2017 Regulation 15, claim settlement is mandated within 30 days of final documents with consolidated queries within 15 days, and itemized deduction justification referencing Annexure I.",
  },
  {
    fileName: "sample-bank-dispute.pdf",
    bannerTitle: "UNAUTHORIZED ELECTRONIC TRANSACTION DISPUTE STATEMENT",
    bannerSubtitle: "Redacted Sample Indian Banking / UPI Fraud Dispute Document (For Pipeline Verification)",
    providerName: "HDFC Bank Limited",
    providerAddress: "HDFC Bank House, Senapati Bapat Marg, Lower Parel, Mumbai - 400013 | IFSC: HDFC0000001",
    badgeText: "TEST DOCUMENT",
    metadata: [
      { label: "Account Holder", value: "Arjun Deshmukh" },
      { label: "Savings Account ID", value: "HDFC-SB-XXXXXX9104" },
      { label: "UTR / Transaction Ref", value: "UTR-634819204512" },
      { label: "Statement Period", value: "01 Dec 2026 to 15 Dec 2026" },
      { label: "Dispute Response Due Date", value: "2026-12-22" },
      { label: "Linked Debit Card Ref", value: "XXXX-XXXX-XXXX-7412" },
    ],
    headlineAmountLabel: "Total Disputed Unauthorized Amount (INR)",
    headlineAmountValue: "Rs. 18,450.00",
    lineItems: [
      {
        description: "Unauthorized UPI P2M Merchant Debit on 10 Dec 2026 (QUICKPAY DIGITAL, Ref UTR-634819204512)",
        amountInr: "Rs. 14,950.00",
      },
      {
        description: "Unauthorized Cross-Border Debit Card POS Charge & Dynamic Markup Fee (10 Dec 2026)",
        amountInr: "Rs. 3,500.00",
      },
    ],
    summaryNotes: [
      "Dispute Summary: Customer reported both unauthorized debits totaling Rs. 18,450.00 within 24 hours of SMS alert and requested immediate card/UPI block and T+10 shadow credit.",
      "Liability Assessment: Timely reporting within 3 working days invokes Zero Customer Liability under RBI Circular DBR.No.Leg.BC.78/09.07.005/2017-18.",
    ],
    escalationHeading: "BANK NODAL OFFICER & RBI OMBUDSMAN ESCALATION CONTACTS",
    escalationLines: [
      "Principal Nodal Officer: nodal.officer@hdfcbank.example.in",
      "Digital & Card Dispute Cell: grievance.redressal@hdfcbank.example.in",
      "RBI Integrated Ombudsman (CMS): cms.rbi.org.in (Escalate if unresolved after 30 days)",
    ],
    regulatoryNote:
      "Statutory Notice: Under RBI Circular DBR.No.Leg.BC.78/09.07.005/2017-18 (Zero Liability) and RBI Circular DPSS.CO.PD No.629/02.01.014/2019-20 (T+5 Auto-Reversal), banks must provide shadow reversal within T+10 working days and bear the burden of proof.",
  },
];

async function main(): Promise<void> {
  const outDir = path.resolve(process.cwd(), "public", "samples");
  fs.mkdirSync(outDir, { recursive: true });

  for (const spec of SAMPLE_SPECS) {
    const bytes = await buildSamplePdf(spec);
    const outPath = path.join(outDir, spec.fileName);
    fs.writeFileSync(outPath, bytes);
    console.log(`Generated ${outPath} (${bytes.byteLength} bytes)`);
  }
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`Failed to generate sample PDFs: ${message}`);
  process.exit(1);
});
