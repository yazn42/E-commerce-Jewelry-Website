import { ArrowLeft } from "lucide-react";
import "./BackButton.css";

function BackButton({ children, onClick }) {
  return (
    <button type="button" className="admin-back-button" onClick={onClick}>
      <ArrowLeft size={15} strokeWidth={1.8} />
      <span>{children}</span>
    </button>
  );
}

export default BackButton;
