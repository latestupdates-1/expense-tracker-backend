import { Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import { TransactionType } from '../generated/prisma/client.js';
import {
  formatCurrency,
  formatSavingsRate,
  formatShare,
  formatSignedCurrency,
} from './report-format.js';
import type { ReportData, ReportTransaction } from './report.types.js';

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MARGIN = 45.3543; // 16mm
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;
const FOOTER_AREA = 22;
const CONTENT_BOTTOM = PAGE_HEIGHT - MARGIN - FOOTER_AREA;
const TABLE_HEADER_HEIGHT = 20;
const TABLE_ROW_HEIGHT = 18;

const COLOR_SLATE = '#1E293B';
const COLOR_MUTED = '#64748B';
const COLOR_BORDER = '#CBD5E1';
const COLOR_ROW_ALT = '#F8FAFC';
const COLOR_HEADER_BG = '#F1F5F9';
const COLOR_GREEN = '#16A34A';
const COLOR_GREEN_SOFT = '#DCFCE7';
const COLOR_RED = '#DC2626';

const FONT_REGULAR = 'DejaVuSans';
const FONT_BOLD = 'DejaVuSans-Bold';
const FONT_DIR = path.resolve(
  import.meta.dirname,
  '../../assets/fonts/dejavu-sans',
);
const FONT_REGULAR_PATH = path.join(FONT_DIR, 'DejaVuSans.ttf');
const FONT_BOLD_PATH = path.join(FONT_DIR, 'DejaVuSans-Bold.ttf');

function monthLabel(month: number): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(2024, month - 1, 1)));
}

class ReportPdfLayout {
  private y = MARGIN;
  private pageNumber = 0;

  constructor(
    private readonly doc: PDFKit.PDFDocument,
    private readonly data: ReportData,
    private readonly includeTransactions: boolean,
    private readonly totalPages: number,
    private readonly measureOnly: boolean,
  ) {}

  get pageCount(): number {
    return this.pageNumber;
  }

  render(): void {
    this.addPage(true);
    this.drawSummary();
    if (this.data.meta.type === 'yearly') {
      this.drawMonthlyBreakdown();
    }
    this.drawCategories();
    if (this.includeTransactions) {
      this.drawTransactions();
    }
    if (!this.measureOnly) {
      this.drawFooter();
    }
    this.doc.end();
  }

  private addPage(first: boolean): void {
    if (!first && !this.measureOnly) {
      this.drawFooter();
    }

    this.doc.addPage({
      size: 'A4',
      layout: 'portrait',
      margins: {
        top: MARGIN,
        bottom: MARGIN,
        left: MARGIN,
        right: MARGIN,
      },
    });
    this.pageNumber += 1;
    this.y = MARGIN;

    if (first) {
      this.drawFirstPageHeader();
    } else {
      this.drawRunningHeader();
    }
  }

  private drawFirstPageHeader(): void {
    const { doc, data } = this;
    const meta = data.meta;

    doc
      .fillColor(COLOR_GREEN)
      .font(FONT_BOLD)
      .fontSize(9)
      .text('MY FINANCE', MARGIN, this.y, {
        width: CONTENT_WIDTH,
        characterSpacing: 1.6,
      });
    this.y += 16;

    doc
      .fillColor(COLOR_SLATE)
      .font(FONT_BOLD)
      .fontSize(25)
      .text(meta.periodLabel, MARGIN, this.y, { width: CONTENT_WIDTH });
    this.y += 32;

    if (meta.partialLabel) {
      doc
        .fillColor(COLOR_GREEN)
        .font(FONT_BOLD)
        .fontSize(10)
        .text(meta.partialLabel, MARGIN, this.y, { width: CONTENT_WIDTH });
      this.y += 15;
    }

    doc
      .fillColor(COLOR_MUTED)
      .font(FONT_REGULAR)
      .fontSize(8.5)
      .text(
        `${meta.startDate} to ${meta.endDate}  ·  Generated ${meta.generatedAt}`,
        MARGIN,
        this.y,
        { width: CONTENT_WIDTH },
      );
    this.y += 14;

    if (meta.userDisplayName) {
      doc
        .fillColor(COLOR_MUTED)
        .font(FONT_REGULAR)
        .fontSize(8.5)
        .text(`Prepared for ${meta.userDisplayName}`, MARGIN, this.y, {
          width: CONTENT_WIDTH,
        });
      this.y += 14;
    }

    this.drawRule();
    this.y += 18;
  }

  private drawRunningHeader(): void {
    const { doc, data } = this;
    const meta = data.meta;

    doc
      .fillColor(COLOR_GREEN)
      .font(FONT_BOLD)
      .fontSize(8)
      .text('MY FINANCE', MARGIN, this.y, {
        width: CONTENT_WIDTH * 0.4,
        characterSpacing: 1.2,
      });
    doc
      .fillColor(COLOR_MUTED)
      .font(FONT_REGULAR)
      .fontSize(8)
      .text(
        `${meta.periodLabel}${meta.partialLabel ? ` · ${meta.partialLabel}` : ''}`,
        MARGIN,
        this.y,
        { width: CONTENT_WIDTH, align: 'right' },
      );
    this.y += 12;
    this.drawRule();
    this.y += 14;
  }

  private drawFooter(): void {
    if (this.measureOnly) {
      return;
    }

    const { doc, data } = this;
    const footerY = PAGE_HEIGHT - MARGIN - 10;

    doc
      .fillColor(COLOR_MUTED)
      .font(FONT_REGULAR)
      .fontSize(7.5)
      .text(
        `${data.meta.periodLabel}${data.meta.partialLabel ? ` (${data.meta.partialLabel})` : ''}`,
        MARGIN,
        footerY,
        { width: CONTENT_WIDTH * 0.65, lineBreak: false },
      );
    doc
      .fillColor(COLOR_MUTED)
      .font(FONT_REGULAR)
      .fontSize(7.5)
      .text(`Page ${this.pageNumber} of ${this.totalPages}`, MARGIN, footerY, {
        width: CONTENT_WIDTH,
        align: 'right',
        lineBreak: false,
      });
  }

  private drawRule(): void {
    const { doc } = this;
    doc
      .save()
      .strokeColor(COLOR_BORDER)
      .lineWidth(0.6)
      .moveTo(MARGIN, this.y)
      .lineTo(PAGE_WIDTH - MARGIN, this.y)
      .stroke()
      .restore();
  }

  private ensureSpace(height: number): boolean {
    if (this.y + height > CONTENT_BOTTOM) {
      this.addPage(false);
      return true;
    }
    return false;
  }

  private drawSectionHeading(title: string, minimumContent: number): void {
    this.ensureSpace(22 + minimumContent);
    this.doc
      .fillColor(COLOR_SLATE)
      .font(FONT_BOLD)
      .fontSize(13)
      .text(title, MARGIN, this.y, { width: CONTENT_WIDTH });
    this.y += 20;
  }

  private drawSummary(): void {
    const { doc, data } = this;
    const { totals, meta } = data;
    const gap = 8;
    const cardWidth = (CONTENT_WIDTH - gap * 2) / 3;
    const cardHeight = 46;
    const cards: Array<{ label: string; value: string; color?: string }> = [
      {
        label: 'Income',
        value: formatCurrency(totals.income, meta.currency),
        color: COLOR_GREEN,
      },
      {
        label: 'Expenses',
        value: formatCurrency(totals.expenses, meta.currency),
        color: COLOR_RED,
      },
      {
        label: 'Net',
        value: formatSignedCurrency(totals.net, meta.currency),
        color: totals.net.isNegative() ? COLOR_RED : COLOR_GREEN,
      },
      {
        label: 'Transactions',
        value: String(totals.transactionCount),
      },
      {
        label: 'Savings rate',
        value: formatSavingsRate(totals.savingsRate),
      },
    ];

    this.drawSectionHeading('Summary', cardHeight);

    for (let start = 0; start < cards.length; start += 3) {
      if (this.y + cardHeight > CONTENT_BOTTOM) {
        this.addPage(false);
      }

      const rowCards = cards.slice(start, start + 3);
      rowCards.forEach((card, column) => {
        const x = MARGIN + column * (cardWidth + gap);
        const y = this.y;

        doc
          .save()
          .roundedRect(x, y, cardWidth, cardHeight, 4)
          .fillAndStroke(COLOR_ROW_ALT, COLOR_BORDER)
          .restore();

        doc
          .fillColor(COLOR_MUTED)
          .font(FONT_REGULAR)
          .fontSize(7.5)
          .text(card.label.toUpperCase(), x + 8, y + 8, {
            width: cardWidth - 16,
            characterSpacing: 0.5,
          });
        doc
          .fillColor(card.color ?? COLOR_SLATE)
          .font(FONT_BOLD)
          .fontSize(12)
          .text(card.value, x + 8, y + 23, {
            width: cardWidth - 16,
            lineBreak: false,
            ellipsis: true,
          });
      });

      this.y += cardHeight + (start + 3 < cards.length ? gap : 0);
    }

    this.y += 20;
  }

  private drawTableHeader(
    columns: Array<{ label: string; x: number; width: number; align?: 'left' | 'right' }>,
  ): void {
    const { doc } = this;
    doc
      .save()
      .rect(MARGIN, this.y, CONTENT_WIDTH, TABLE_HEADER_HEIGHT)
      .fill(COLOR_HEADER_BG)
      .restore();

    for (const column of columns) {
      doc
        .fillColor(COLOR_MUTED)
        .font(FONT_BOLD)
        .fontSize(7.5)
        .text(column.label.toUpperCase(), column.x, this.y + 6, {
          width: column.width,
          align: column.align ?? 'left',
          lineBreak: false,
          characterSpacing: 0.4,
        });
    }
    this.y += TABLE_HEADER_HEIGHT;
  }

  private drawMonthlyBreakdown(): void {
    const { doc, data } = this;
    const meta = data.meta;
    const monthWidth = 86;
    const amountWidth = (CONTENT_WIDTH - monthWidth) / 3;
    const columns = [
      { label: 'Month', x: MARGIN, width: monthWidth },
      {
        label: 'Income',
        x: MARGIN + monthWidth,
        width: amountWidth,
        align: 'right' as const,
      },
      {
        label: 'Expenses',
        x: MARGIN + monthWidth + amountWidth,
        width: amountWidth,
        align: 'right' as const,
      },
      {
        label: 'Net',
        x: MARGIN + monthWidth + amountWidth * 2,
        width: amountWidth,
        align: 'right' as const,
      },
    ];

    this.drawSectionHeading(
      'Monthly breakdown',
      TABLE_HEADER_HEIGHT + TABLE_ROW_HEIGHT,
    );
    this.drawTableHeader(columns);

    for (const month of data.months) {
      if (this.y + TABLE_ROW_HEIGHT > CONTENT_BOTTOM) {
        this.addPage(false);
        this.drawTableHeader(columns);
      }

      const baseline = this.y + 5;
      doc
        .fillColor(COLOR_SLATE)
        .font(FONT_REGULAR)
        .fontSize(8.5)
        .text(monthLabel(month.month), columns[0].x, baseline, {
          width: columns[0].width,
          lineBreak: false,
        });
      doc
        .fillColor(COLOR_SLATE)
        .font(FONT_REGULAR)
        .fontSize(8.5)
        .text(
          formatCurrency(month.income, meta.currency),
          columns[1].x,
          baseline,
          { width: columns[1].width, align: 'right', lineBreak: false },
        );
      doc
        .fillColor(COLOR_SLATE)
        .font(FONT_REGULAR)
        .fontSize(8.5)
        .text(
          formatCurrency(month.expenses, meta.currency),
          columns[2].x,
          baseline,
          { width: columns[2].width, align: 'right', lineBreak: false },
        );
      doc
        .fillColor(COLOR_SLATE)
        .font(FONT_REGULAR)
        .fontSize(8.5)
        .text(
          formatSignedCurrency(month.net, meta.currency),
          columns[3].x,
          baseline,
          { width: columns[3].width, align: 'right', lineBreak: false },
        );

      this.y += TABLE_ROW_HEIGHT;
    }

    if (this.y + TABLE_ROW_HEIGHT > CONTENT_BOTTOM) {
      this.addPage(false);
      this.drawTableHeader(columns);
    }

    doc
      .save()
      .strokeColor(COLOR_BORDER)
      .lineWidth(0.5)
      .moveTo(MARGIN, this.y)
      .lineTo(PAGE_WIDTH - MARGIN, this.y)
      .stroke()
      .restore();

    const baseline = this.y + 5;
    doc
      .fillColor(COLOR_SLATE)
      .font(FONT_BOLD)
      .fontSize(8.5)
      .text('Total', columns[0].x, baseline, {
        width: columns[0].width,
        lineBreak: false,
      });
    doc
      .fillColor(COLOR_SLATE)
      .font(FONT_BOLD)
      .fontSize(8.5)
      .text(
        formatCurrency(data.totals.income, meta.currency),
        columns[1].x,
        baseline,
        { width: columns[1].width, align: 'right', lineBreak: false },
      );
    doc
      .fillColor(COLOR_SLATE)
      .font(FONT_BOLD)
      .fontSize(8.5)
      .text(
        formatCurrency(data.totals.expenses, meta.currency),
        columns[2].x,
        baseline,
        { width: columns[2].width, align: 'right', lineBreak: false },
      );
    doc
      .fillColor(COLOR_SLATE)
      .font(FONT_BOLD)
      .fontSize(8.5)
      .text(
        formatSignedCurrency(data.totals.net, meta.currency),
        columns[3].x,
        baseline,
        { width: columns[3].width, align: 'right', lineBreak: false },
      );
    this.y += TABLE_ROW_HEIGHT + 16;
  }

  private drawCategories(): void {
    const { doc, data } = this;
    const meta = data.meta;

    this.drawSectionHeading(
      'Spending by category',
      TABLE_HEADER_HEIGHT + TABLE_ROW_HEIGHT,
    );

    if (data.categories.length === 0) {
      doc
        .fillColor(COLOR_MUTED)
        .font(FONT_REGULAR)
        .fontSize(9)
        .text('No expenses in this period.', MARGIN, this.y, {
          width: CONTENT_WIDTH,
        });
      this.y += 16;
      return;
    }

    const categoryWidth = CONTENT_WIDTH - 94 - 54 - 96 - 24;
    const columns = [
      { label: 'Category', x: MARGIN, width: categoryWidth },
      {
        label: 'Amount',
        x: MARGIN + categoryWidth + 8,
        width: 94,
        align: 'right' as const,
      },
      {
        label: 'Share',
        x: MARGIN + categoryWidth + 8 + 94 + 8,
        width: 54,
        align: 'right' as const,
      },
      {
        label: 'Distribution',
        x: MARGIN + categoryWidth + 8 + 94 + 8 + 54 + 8,
        width: 96,
      },
    ];

    this.drawTableHeader(columns);
    const barX = columns[3].x;
    const maxBarWidth = columns[3].width;
    const maxAmount = data.categories[0]?.amount ?? null;

    for (const category of data.categories) {
      if (this.y + TABLE_ROW_HEIGHT > CONTENT_BOTTOM) {
        this.addPage(false);
        this.drawTableHeader(columns);
      }

      const baseline = this.y + 5;
      doc
        .fillColor(COLOR_SLATE)
        .font(FONT_REGULAR)
        .fontSize(8.5)
        .text(category.name, columns[0].x, baseline, {
          width: columns[0].width,
          height: TABLE_ROW_HEIGHT - 4,
          ellipsis: true,
          lineBreak: false,
        });

      doc
        .fillColor(COLOR_SLATE)
        .font(FONT_REGULAR)
        .fontSize(8.5)
        .text(
          formatCurrency(category.amount, meta.currency),
          columns[1].x,
          baseline,
          { width: columns[1].width, align: 'right', lineBreak: false },
        );
      doc
        .fillColor(COLOR_MUTED)
        .font(FONT_REGULAR)
        .fontSize(8.5)
        .text(formatShare(category.share), columns[2].x, baseline, {
          width: columns[2].width,
          align: 'right',
          lineBreak: false,
        });

      const barY = this.y + 6;
      doc
        .save()
        .roundedRect(barX, barY, maxBarWidth, 6, 3)
        .fill(COLOR_GREEN_SOFT)
        .restore();

      const ratio =
        maxAmount && !maxAmount.isZero()
          ? category.amount.div(maxAmount).toNumber()
          : 0;
      const barWidth = Math.max(
        category.amount.isPositive() ? 2 : 0,
        Math.min(1, Math.max(0, ratio)) * maxBarWidth,
      );
      if (barWidth > 0) {
        doc
          .save()
          .roundedRect(barX, barY, barWidth, 6, 3)
          .fill(COLOR_GREEN)
          .restore();
      }

      this.y += TABLE_ROW_HEIGHT;
    }

    if (this.y + TABLE_ROW_HEIGHT > CONTENT_BOTTOM) {
      this.addPage(false);
      this.drawTableHeader(columns);
    }

    doc
      .save()
      .strokeColor(COLOR_BORDER)
      .lineWidth(0.5)
      .moveTo(MARGIN, this.y)
      .lineTo(PAGE_WIDTH - MARGIN, this.y)
      .stroke()
      .restore();

    const baseline = this.y + 5;
    doc
      .fillColor(COLOR_SLATE)
      .font(FONT_BOLD)
      .fontSize(8.5)
      .text('Total', columns[0].x, baseline, {
        width: columns[0].width,
        lineBreak: false,
      });
    doc
      .fillColor(COLOR_SLATE)
      .font(FONT_BOLD)
      .fontSize(8.5)
      .text(
        formatCurrency(data.totals.expenses, meta.currency),
        columns[1].x,
        baseline,
        { width: columns[1].width, align: 'right', lineBreak: false },
      );
    doc
      .fillColor(COLOR_SLATE)
      .font(FONT_BOLD)
      .fontSize(8.5)
      .text(
        data.totals.expenses.isZero() ? '' : '100.0%',
        columns[2].x,
        baseline,
        { width: columns[2].width, align: 'right', lineBreak: false },
      );
    this.y += TABLE_ROW_HEIGHT + 16;
  }

  private transactionRowHeight(transaction: ReportTransaction): number {
    const { doc } = this;
    const descriptionWidth = CONTENT_WIDTH - 58 - 104 - 82 - 24;
    doc.font(FONT_REGULAR).fontSize(8);
    const descriptionHeight = doc.heightOfString(transaction.description, {
      width: descriptionWidth,
    });
    return Math.max(TABLE_ROW_HEIGHT, descriptionHeight + 9, 30);
  }

  private drawTransactions(): void {
    const { doc, data } = this;
    const meta = data.meta;
    const dateWidth = 58;
    const typeWidth = 104;
    const amountWidth = 82;
    const descriptionWidth =
      CONTENT_WIDTH - dateWidth - typeWidth - amountWidth - 24;

    const columns = [
      { label: 'Date', x: MARGIN, width: dateWidth },
      {
        label: 'Description',
        x: MARGIN + dateWidth + 8,
        width: descriptionWidth,
      },
      {
        label: 'Type / Category',
        x: MARGIN + dateWidth + 8 + descriptionWidth + 8,
        width: typeWidth,
      },
      {
        label: 'Amount',
        x: MARGIN + dateWidth + 8 + descriptionWidth + 8 + typeWidth + 8,
        width: amountWidth,
        align: 'right' as const,
      },
    ];

    this.drawSectionHeading(
      'Transactions',
      TABLE_HEADER_HEIGHT + 30,
    );

    if (data.transactions.length === 0) {
      doc
        .fillColor(COLOR_MUTED)
        .font(FONT_REGULAR)
        .fontSize(9)
        .text('No transactions in this period.', MARGIN, this.y, {
          width: CONTENT_WIDTH,
        });
      this.y += 16;
      return;
    }

    this.drawTableHeader(columns);

    for (let index = 0; index < data.transactions.length; index += 1) {
      const transaction = data.transactions[index];
      const rowHeight = this.transactionRowHeight(transaction);

      if (this.y + rowHeight > CONTENT_BOTTOM) {
        this.addPage(false);
        this.drawTableHeader(columns);
      }

      if (index % 2 === 1) {
        doc
          .save()
          .rect(MARGIN, this.y, CONTENT_WIDTH, rowHeight)
          .fill(COLOR_ROW_ALT)
          .restore();
      }

      const textY = this.y + 5;
      doc
        .fillColor(COLOR_SLATE)
        .font(FONT_REGULAR)
        .fontSize(8)
        .text(transaction.date, columns[0].x, textY, {
          width: columns[0].width,
          lineBreak: false,
        });
      doc
        .fillColor(COLOR_SLATE)
        .font(FONT_REGULAR)
        .fontSize(8)
        .text(transaction.description, columns[1].x, textY, {
          width: columns[1].width,
        });

      const isIncome = transaction.type === TransactionType.INCOME;
      doc
        .fillColor(isIncome ? COLOR_GREEN : COLOR_RED)
        .font(FONT_BOLD)
        .fontSize(8)
        .text(isIncome ? 'Income' : 'Expense', columns[2].x, textY, {
          width: columns[2].width,
          lineBreak: false,
        });
      doc
        .fillColor(COLOR_MUTED)
        .font(FONT_REGULAR)
        .fontSize(7.5)
        .text(transaction.categoryName, columns[2].x, textY + 10, {
          width: columns[2].width,
          height: 22,
          ellipsis: true,
        });

      doc
        .fillColor(COLOR_SLATE)
        .font(FONT_BOLD)
        .fontSize(8)
        .text(
          formatSignedCurrency(transaction.amount, meta.currency),
          columns[3].x,
          textY,
          {
            width: columns[3].width,
            align: 'right',
            lineBreak: false,
          },
        );

      this.y += rowHeight;
    }
  }
}

export interface ReportPdfOptions {
  includeTransactions: boolean;
}

function createDocument(data: ReportData): PDFKit.PDFDocument {
  const doc = new PDFDocument({
    autoFirstPage: false,
    size: 'A4',
    layout: 'portrait',
    margin: MARGIN,
    compress: true,
    info: {
      Title: data.meta.periodLabel,
      Author: 'My Finance',
      Producer: 'My Finance',
      Creator: 'My Finance',
    },
  });

  doc.registerFont(FONT_REGULAR, FONT_REGULAR_PATH);
  doc.registerFont(FONT_BOLD, FONT_BOLD_PATH);
  return doc;
}

function discardStream(): Writable {
  return new Writable({
    write(_chunk, _encoding, callback) {
      callback();
    },
  });
}

/** Dry-run layout to count pages so footers can show "Page X of Y". */
export async function countReportPdfPages(
  data: ReportData,
  options: ReportPdfOptions,
): Promise<number> {
  const doc = createDocument(data);
  const sink = discardStream();
  const finished = new Promise<void>((resolve, reject) => {
    sink.on('finish', resolve);
    sink.on('error', reject);
    doc.on('error', reject);
  });

  doc.pipe(sink);
  const layout = new ReportPdfLayout(
    doc,
    data,
    options.includeTransactions,
    0,
    true,
  );
  layout.render();
  await finished;
  return layout.pageCount;
}

export async function streamReportPdf(
  data: ReportData,
  options: ReportPdfOptions,
  output: NodeJS.WritableStream,
): Promise<void> {
  const totalPages = await countReportPdfPages(data, options);
  const doc = createDocument(data);
  const done = pipeline(doc, output);
  const layout = new ReportPdfLayout(
    doc,
    data,
    options.includeTransactions,
    totalPages,
    false,
  );

  try {
    layout.render();
  } catch (error) {
    doc.destroy(error instanceof Error ? error : new Error(String(error)));
  }

  await done;
}
