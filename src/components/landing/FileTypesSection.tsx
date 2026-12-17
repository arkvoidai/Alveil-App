import {
  Banknote,
  ClipboardList,
  FileSpreadsheet,
  FileText,
  Landmark,
  Package,
  Receipt,
  Tag,
  Users,
} from 'lucide-react';
import { Marquee } from '../motion/Marquee';

const FILE_TYPE_ITEMS = [
  { label: 'Excel', Icon: FileSpreadsheet },
  { label: 'CSV', Icon: FileText },
  { label: 'Bank statements', Icon: Landmark },
  { label: 'Invoices', Icon: Receipt },
  { label: 'CRM exports', Icon: Users },
  { label: 'Inventory lists', Icon: Package },
  { label: 'Price lists', Icon: Tag },
  { label: 'Payroll sheets', Icon: Banknote },
  { label: 'Purchase orders', Icon: ClipboardList },
] as const;

export function FileTypesSection() {
  return (
    <section
      data-theme="light"
      aria-label="Supported spreadsheet workflows"
      className="border-y border-[var(--line)] bg-[var(--paper)] py-7 sm:py-9"
    >
      <div className="mx-auto max-w-[1240px] px-4 sm:px-6">
        <Marquee durationSec={38} edgeFade gapClassName="gap-3.5 pr-3.5">
          {FILE_TYPE_ITEMS.map(({ label, Icon }) => (
            <span
              key={label}
              className="inline-flex min-h-[44px] items-center gap-2.5 rounded-[var(--radius-pill)] border border-[var(--line)] bg-[var(--paper-2)] px-4 py-2 text-[14px] font-medium text-[var(--ink)] whitespace-nowrap"
            >
              <Icon
                className="h-4 w-4 shrink-0 text-[var(--slate)]"
                aria-hidden="true"
              />
              <span>{label}</span>
            </span>
          ))}
        </Marquee>
      </div>
    </section>
  );
}
