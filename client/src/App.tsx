import { NavLink, Route, Routes } from "react-router-dom";
import Accounts from "./pages/Accounts";
import Invoices from "./pages/Invoices";
import InvoiceDetail from "./pages/InvoiceDetail";
import Ledger from "./pages/Ledger";

export default function App() {
  return (
    <div className="layout">
      <header className="topbar">
        <span className="brand">Payment Ledger</span>
        <nav>
          <NavLink to="/" end>
            Invoices
          </NavLink>
          <NavLink to="/accounts">Accounts</NavLink>
          <NavLink to="/ledger">Ledger</NavLink>
        </nav>
      </header>
      <main>
        <Routes>
          <Route path="/" element={<Invoices />} />
          <Route path="/invoices/:id" element={<InvoiceDetail />} />
          <Route path="/accounts" element={<Accounts />} />
          <Route path="/ledger" element={<Ledger />} />
        </Routes>
      </main>
    </div>
  );
}
