export const DEPARTMENTS = [
  'sales',
  'finance',
  'recovery',
  'complaints',
  'leads',
  'transfer',
] as const;

export type Department = (typeof DEPARTMENTS)[number];

export const DEPARTMENT_LABELS: Record<Department, string> = {
  sales: 'Sales',
  finance: 'Finance',
  recovery: 'Recovery',
  complaints: 'Customer Service and Complaints',
  leads: 'Marketing and Leads',
  transfer: 'File Transfer and Possession',
};
