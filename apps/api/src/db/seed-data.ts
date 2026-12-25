import { DEPARTMENTS, DEPARTMENT_LABELS } from '@one-inbox/shared';
import bcrypt from 'bcryptjs';
import type { installments, owners, plots, users, dealers } from './schema';

export type UserSeed = typeof users.$inferInsert & { id: number };
export type PlotSeed = typeof plots.$inferInsert & { id: number };
export type OwnerSeed = typeof owners.$inferInsert & { id: number };
export type DealerSeed = typeof dealers.$inferInsert & { id: number };
export type InstallmentSeed = typeof installments.$inferInsert & { id: number };

export interface SeedDataset {
  users: UserSeed[];
  plots: PlotSeed[];
  owners: OwnerSeed[];
  dealers: DealerSeed[];
  installments: InstallmentSeed[];
}

function buildPlots(): PlotSeed[] {
  const result: PlotSeed[] = [];
  let nextId = 1;

  // Block A (10 plots): includes A-118 (available, 5 marla) and A-133 (booked, owner with 5 Dec paid + late fee)
  const blockANumbers = [
    '101',
    '102',
    '103',
    '104',
    '105',
    '106',
    '107',
    '108',
    '118',
    '133',
  ];
  for (const num of blockANumbers) {
    if (num === '118') {
      result.push({
        id: nextId++,
        block: 'A',
        number: '118',
        label: 'A-118',
        size_marla: 5,
        status: 'available',
        price_pkr: 4500000,
      });
    } else if (num === '133') {
      result.push({
        id: nextId++,
        block: 'A',
        number: '133',
        label: 'A-133',
        size_marla: 10,
        status: 'booked',
        price_pkr: 8500000,
      });
    } else {
      const idx = Number(num) - 100;
      const size = idx % 3 === 0 ? 10 : idx % 2 === 0 ? 7 : 5;
      const status = idx <= 6 ? 'sold' : idx <= 8 ? 'booked' : 'available';
      result.push({
        id: nextId++,
        block: 'A',
        number: num,
        label: `A-${num}`,
        size_marla: size,
        status,
        price_pkr: size * 850000,
      });
    }
  }

  // Block B (10 plots): includes B-117 (owner Zubair Ahmed, 3 overdue installments)
  const blockBNumbers = [
    '101',
    '102',
    '103',
    '104',
    '105',
    '106',
    '107',
    '108',
    '109',
    '117',
  ];
  for (const num of blockBNumbers) {
    if (num === '117') {
      result.push({
        id: nextId++,
        block: 'B',
        number: '117',
        label: 'B-117',
        size_marla: 10,
        status: 'booked',
        price_pkr: 9000000,
      });
    } else {
      const idx = Number(num) - 100;
      const size = idx % 4 === 0 ? 20 : idx % 2 === 0 ? 10 : 5;
      const status =
        idx <= 4
          ? 'booked'
          : idx <= 7
            ? 'sold'
            : idx === 8
              ? 'transferred'
              : 'available';
      result.push({
        id: nextId++,
        block: 'B',
        number: num,
        label: `B-${num}`,
        size_marla: size,
        status,
        price_pkr: size * 900000,
      });
    }
  }

  // Block C (10 plots)
  for (let i = 1; i <= 10; i++) {
    const num = String(100 + i);
    const size = i % 3 === 0 ? 10 : i % 2 === 0 ? 7 : 5;
    const status =
      i <= 3
        ? 'booked'
        : i <= 5
          ? 'sold'
          : i === 6
            ? 'transferred'
            : 'available';
    result.push({
      id: nextId++,
      block: 'C',
      number: num,
      label: `C-${num}`,
      size_marla: size,
      status,
      price_pkr: size * 780000,
    });
  }

  // Block D (10 plots)
  for (let i = 1; i <= 10; i++) {
    const num = String(100 + i);
    const size = i % 4 === 0 ? 20 : i % 2 === 0 ? 10 : 5;
    const status = i <= 2 ? 'booked' : i === 3 ? 'transferred' : 'available';
    result.push({
      id: nextId++,
      block: 'D',
      number: num,
      label: `D-${num}`,
      size_marla: size,
      status,
      price_pkr: size * 750000,
    });
  }

  return result;
}

const FAKE_OWNER_NAMES = [
  'Kamran Siddiqui',
  'Sadia Nawaz',
  'Faisal Qureshi',
  'Hina Javed',
  'Imran Malik',
  'Nadia Farooq',
  'Bilal Raza',
  'Ayesha Tariq',
  'Usman Ghani',
  'Mehwish Khalid',
  'Salman Haider',
  'Zainab Akhtar',
  'Hamza Sheikh',
  'Sanaullah Khan',
  'Rabia Iqbal',
  'Adnan Mirza',
  'Farhan Butt',
  'Kiran Zahid',
  'Waqas Mehmood',
  'Anum Aslam',
  'Noman Aziz',
  'Shazia Parveen',
  'Danish Hussain',
];

/**
 * Builds the deterministic demo dataset shared by `db:seed` and `db:seed:sql`.
 */
export async function buildSeedDataset(): Promise<SeedDataset> {
  // 1. Users: one per department + one admin (bcrypt-hashed passwords)
  const demoPasswordHash = await bcrypt.hash('DemoPass123!', 10);
  const adminPasswordHash = await bcrypt.hash('AdminPass123!', 10);

  const userRows: UserSeed[] = [
    ...DEPARTMENTS.map((dept, index) => ({
      id: index + 1,
      name: `${DEPARTMENT_LABELS[dept]} Officer`,
      email: `${dept}@oneinbox.demo`,
      password_hash: demoPasswordHash,
      department: dept,
      role: 'staff' as const,
    })),
    {
      id: DEPARTMENTS.length + 1,
      name: 'System Admin',
      email: 'admin@oneinbox.demo',
      password_hash: adminPasswordHash,
      department: null,
      role: 'admin' as const,
    },
  ];

  // 2. Plots: 40 plots across blocks A to D
  const plotRows = buildPlots();
  const plotByLabel = new Map(plotRows.map((p) => [p.label, p]));

  // 3. Owners: 25 owners (A-133, B-117 Zubair Ahmed, plus 23 other non-available plots)
  const plotA133 = plotByLabel.get('A-133')!;
  const plotB117 = plotByLabel.get('B-117')!;
  const otherOwnedPlots = plotRows
    .filter(
      (p) =>
        p.status !== 'available' &&
        p.label !== 'A-133' &&
        p.label !== 'B-117',
    )
    .slice(0, 23);

  const ownerRows: OwnerSeed[] = [
    {
      id: 1,
      name: 'Tariq Mahmood',
      phone: '+92-300-5550133',
      plot_id: plotA133.id,
    },
    {
      id: 2,
      name: 'Zubair Ahmed',
      phone: '+92-321-5550117',
      plot_id: plotB117.id,
    },
    ...otherOwnedPlots.map((plot, idx) => ({
      id: idx + 3,
      name: FAKE_OWNER_NAMES[idx],
      phone: `+92-301-555${String(1000 + idx)}`,
      plot_id: plot.id,
    })),
  ];

  // 4. Dealers: 5 dealers
  const dealerRows: DealerSeed[] = [
    {
      id: 1,
      agency: 'Crescent Estate & Builders',
      contact_person: 'Haris Chaudhry',
      phone: '+92-300-5552001',
    },
    {
      id: 2,
      agency: 'Al-Noor Property Advisors',
      contact_person: 'Kashif Mehmood',
      phone: '+92-321-5552002',
    },
    {
      id: 3,
      agency: 'Margalla Associates',
      contact_person: 'Sohail Abbasi',
      phone: '+92-333-5552003',
    },
    {
      id: 4,
      agency: 'Lahore Skyline Realtors',
      contact_person: 'Umer Dar',
      phone: '+92-345-5552004',
    },
    {
      id: 5,
      agency: 'Indus Valley Properties',
      contact_person: 'Rizwan Shah',
      phone: '+92-312-5552005',
    },
  ];

  // 5. Installments: A-133 paid 5 Dec + late fee, B-117 3 overdue, plus sample plots
  const installmentDrafts: Array<Omit<InstallmentSeed, 'id'>> = [
    // A-133: paid 5 Dec installment with a late fee
    {
      plot_id: plotA133.id,
      due_date: '2026-11-01',
      amount_pkr: 500000,
      paid_date: '2026-11-01',
      late_fee_pkr: 0,
    },
    {
      plot_id: plotA133.id,
      due_date: '2026-12-01',
      amount_pkr: 500000,
      paid_date: '2026-12-05',
      late_fee_pkr: 15000,
    },
    {
      plot_id: plotA133.id,
      due_date: '2027-01-01',
      amount_pkr: 500000,
      paid_date: null,
      late_fee_pkr: 0,
    },

    // B-117 (Zubair Ahmed): 3 overdue installments
    {
      plot_id: plotB117.id,
      due_date: '2026-09-10',
      amount_pkr: 450000,
      paid_date: null,
      late_fee_pkr: 25000,
    },
    {
      plot_id: plotB117.id,
      due_date: '2026-10-10',
      amount_pkr: 450000,
      paid_date: null,
      late_fee_pkr: 25000,
    },
    {
      plot_id: plotB117.id,
      due_date: '2026-11-10',
      amount_pkr: 450000,
      paid_date: null,
      late_fee_pkr: 25000,
    },
  ];

  // Add installments for other booked/sold plots (mix of paid and overdue)
  for (const [idx, plot] of otherOwnedPlots.slice(0, 12).entries()) {
    const baseAmount = Math.round(plot.price_pkr / 10);
    installmentDrafts.push({
      plot_id: plot.id,
      due_date: '2026-10-15',
      amount_pkr: baseAmount,
      paid_date: '2026-10-14',
      late_fee_pkr: 0,
    });
    installmentDrafts.push({
      plot_id: plot.id,
      due_date: '2026-11-15',
      amount_pkr: baseAmount,
      paid_date: idx % 3 === 0 ? null : '2026-11-15',
      late_fee_pkr: idx % 3 === 0 ? 10000 : 0,
    });
    installmentDrafts.push({
      plot_id: plot.id,
      due_date: '2026-12-15',
      amount_pkr: baseAmount,
      paid_date: idx % 2 === 0 ? null : '2026-12-15',
      late_fee_pkr: idx % 2 === 0 ? 5000 : 0,
    });
  }

  const installmentRows: InstallmentSeed[] = installmentDrafts.map(
    (row, idx) => ({
      id: idx + 1,
      ...row,
    }),
  );

  return {
    users: userRows,
    plots: plotRows,
    owners: ownerRows,
    dealers: dealerRows,
    installments: installmentRows,
  };
}
