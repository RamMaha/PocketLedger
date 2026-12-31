export type LedgerRole = "owner" | "editor" | "viewer";

export type SessionInfo = {
  authenticated: boolean;
  user?: {
    userId: string;
    email: string;
    name?: string;
    picture?: string;
  };
  role?: LedgerRole;
  canEdit?: boolean;
  canManageMembers?: boolean;
  ledgerUserId?: string;
};

export type ExpenseItem = {
  id: string;
  userId: string;
  amount: number;
  currency: string;
  category: string;
  merchant?: string;
  note?: string;
  date: string;
  paymentMethod: string;
  receiptFileId?: string;
  receiptName?: string;
};
