import { Link } from "react-router-dom";
import { BrandMark } from "../BrandMark";

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="site-footer-inner">
        <div className="site-footer-brand">
          <BrandMark size={26} />
          <p className="muted">
            A real-time canvas for people who think by moving things around.
          </p>
        </div>

        <nav className="site-footer-links" aria-label="Footer">
          <div>
            <h3>Product</h3>
            <a href="/#features">Features</a>
            <Link to="/tutorials">Tutorials</Link>
            <Link to="/dashboard">Dashboard</Link>
          </div>
          <div>
            <h3>Account</h3>
            <Link to="/login">Sign in</Link>
            <Link to="/register">Create account</Link>
          </div>
        </nav>
      </div>
      <div className="site-footer-base">
        <span className="muted">
          © {new Date().getFullYear()} CanvasTogether
        </span>
        <span className="muted">Exports to PNG, SVG and JSON</span>
      </div>
    </footer>
  );
}
