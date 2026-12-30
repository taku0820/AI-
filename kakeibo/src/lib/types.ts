export type EntryType = "income" | "expense";
export type AccountType = "household" | "business";

export type Category = {
  id: string;
  name: string;
  type: EntryType;
  account_type: AccountType;
  icon: string;
  color: string;
  sort_order: number;
  /** 毎月の予算。支出カテゴリだけで使う。null か未定義なら予算なし */
  monthly_budget?: number | null;
};

export type FixedCost = {
  id: string;
  name: string;
  amount: number;
  category_id: string | null;
  account_type: AccountType;
  payment_method: string;
  day_of_month: number;
  is_active: boolean;
  /** 家計の固定費のうち、副業の経費にする割合（1〜99）。null か未定義なら分けない */
  business_percent?: number | null;
  business_category_id?: string | null;
};

export type Transaction = {
  id: string;
  /** YYYY-MM-DD */
  date: string;
  amount: number;
  type: EntryType;
  category_id: string | null;
  account_type: AccountType;
  memo: string;
  payment_method: string;
  source: "manual" | "receipt" | "csv" | "fixed";
  fixed_cost_id: string | null;
  /** YYYY-MM。固定費をどの月の分として反映したか */
  fixed_cost_month: string | null;
  /** 明細CSVの元の摘要。メモを直しても再取り込み時に重複と判定するために残す */
  import_key?: string | null;
  created_at: string;
};

/** 摘要にキーワードを含む明細を、このカテゴリにする */
export type ImportRule = {
  id: string;
  keyword: string;
  category_id: string;
};

export type Budget = {
  id: string;
  /** YYYY-MM */
  year_month: string;
  amount: number;
  account_type: AccountType;
};

export type Tables = {
  categories: Category;
  fixed_costs: FixedCost;
  transactions: Transaction;
  budgets: Budget;
  import_rules: ImportRule;
};
export type TableName = keyof Tables;
export type NewRow<T extends TableName> = Omit<Tables[T], "id" | "created_at">;
