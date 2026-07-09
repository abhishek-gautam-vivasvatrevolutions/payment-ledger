import { gql } from "@apollo/client";

export const GET_ACCOUNTS = gql`
  query GetAccounts {
    accounts {
      id
      name
      type
      balanceCents
    }
    ledgerIsBalanced
  }
`;

export const CREATE_ACCOUNT = gql`
  mutation CreateAccount($name: String!, $type: AccountType!) {
    createAccount(name: $name, type: $type) {
      id
    }
  }
`;

export const RECORD_TRANSACTION = gql`
  mutation RecordTransaction($description: String!, $entries: [EntryInput!]!) {
    recordTransaction(description: $description, entries: $entries) {
      id
    }
  }
`;

export const GET_INVOICES = gql`
  query GetInvoices {
    invoices {
      id
      invoiceNumber
      effectiveStatus
      dueDate
      totalCents
      paidCents
      remainingCents
      vendorAccount {
        id
        name
      }
      customerAccount {
        id
        name
      }
    }
  }
`;

export const GET_INVOICE = gql`
  query GetInvoice($id: ID!) {
    invoice(id: $id) {
      id
      invoiceNumber
      status
      effectiveStatus
      dueDate
      createdAt
      totalCents
      paidCents
      remainingCents
      vendorAccount {
        id
        name
      }
      customerAccount {
        id
        name
      }
      lineItems {
        id
        description
        quantity
        unitPriceCents
        totalCents
      }
      payments {
        id
        amountCents
        idempotencyKey
        createdAt
      }
    }
  }
`;

export const CREATE_INVOICE = gql`
  mutation CreateInvoice(
    $invoiceNumber: String!
    $vendorAccountId: ID!
    $customerAccountId: ID!
    $dueDate: String!
    $lineItems: [LineItemInput!]!
  ) {
    createInvoice(
      invoiceNumber: $invoiceNumber
      vendorAccountId: $vendorAccountId
      customerAccountId: $customerAccountId
      dueDate: $dueDate
      lineItems: $lineItems
    ) {
      id
    }
  }
`;

export const SEND_INVOICE = gql`
  mutation SendInvoice($id: ID!) {
    sendInvoice(id: $id) {
      id
      status
      effectiveStatus
    }
  }
`;

export const APPLY_PAYMENT = gql`
  mutation ApplyPayment($invoiceId: ID!, $amountCents: Int!, $idempotencyKey: String!) {
    applyPayment(invoiceId: $invoiceId, amountCents: $amountCents, idempotencyKey: $idempotencyKey) {
      duplicate
      payment {
        id
        amountCents
      }
      invoice {
        id
        status
      }
    }
  }
`;

export const GET_LEDGER = gql`
  query GetLedger {
    ledgerTransactions {
      id
      description
      createdAt
      entries {
        id
        direction
        amountCents
        account {
          id
          name
        }
      }
    }
    ledgerIsBalanced
  }
`;
