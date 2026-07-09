export const typeDefs = /* GraphQL */ `
  enum AccountType {
    asset
    liability
    revenue
    expense
  }

  enum Direction {
    debit
    credit
  }

  type Account {
    id: ID!
    name: String!
    type: AccountType!
    balanceCents: Int!
    createdAt: String!
  }

  type LedgerEntry {
    id: ID!
    account: Account!
    direction: Direction!
    amountCents: Int!
  }

  type LedgerTransaction {
    id: ID!
    description: String!
    createdAt: String!
    entries: [LedgerEntry!]!
  }

  type LineItem {
    id: ID!
    description: String!
    quantity: Int!
    unitPriceCents: Int!
    totalCents: Int!
  }

  type Payment {
    id: ID!
    amountCents: Int!
    idempotencyKey: String!
    transactionId: ID!
    createdAt: String!
  }

  type Invoice {
    id: ID!
    invoiceNumber: String!
    vendorAccount: Account!
    customerAccount: Account!
    status: String!
    effectiveStatus: String!
    dueDate: String!
    createdAt: String!
    lineItems: [LineItem!]!
    payments: [Payment!]!
    totalCents: Int!
    paidCents: Int!
    remainingCents: Int!
  }

  type ApplyPaymentResult {
    payment: Payment!
    invoice: Invoice!
    duplicate: Boolean!
  }

  input LineItemInput {
    description: String!
    quantity: Int!
    unitPriceCents: Int!
  }

  input EntryInput {
    accountId: ID!
    direction: Direction!
    amountCents: Int!
  }

  type Query {
    accounts: [Account!]!
    account(id: ID!): Account
    invoices: [Invoice!]!
    invoice(id: ID!): Invoice
    ledgerTransactions: [LedgerTransaction!]!
    ledgerIsBalanced: Boolean!
  }

  type Mutation {
    createAccount(name: String!, type: AccountType!): Account!
    recordTransaction(description: String!, entries: [EntryInput!]!): LedgerTransaction!
    createInvoice(
      invoiceNumber: String!
      vendorAccountId: ID!
      customerAccountId: ID!
      dueDate: String!
      lineItems: [LineItemInput!]!
    ): Invoice!
    sendInvoice(id: ID!): Invoice!
    applyPayment(invoiceId: ID!, amountCents: Int!, idempotencyKey: String!): ApplyPaymentResult!
  }
`;
