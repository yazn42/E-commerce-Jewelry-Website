import { useEffect, useState } from "react";
import { LogOut, X } from "lucide-react";
import { errorMessage } from "../../lib/api";
import "./LogoutConfirmationModal.css";

function LogoutConfirmationModal({ onClose, onConfirm }) {
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === "Escape" && !isLoggingOut) onClose();
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isLoggingOut, onClose]);

  const handleConfirm = async () => {
    setIsLoggingOut(true);
    setError("");
    try {
      await onConfirm();
    } catch (err) {
      setError(errorMessage(err));
      setIsLoggingOut(false);
    }
  };

  return (
    <div
      className="logout-confirmation-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !isLoggingOut) onClose();
      }}
    >
      <section
        className="logout-confirmation-modal"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="logout-confirmation-title"
        aria-describedby="logout-confirmation-description"
      >
        <div className="logout-confirmation-icon">
          <LogOut size={20} aria-hidden="true" />
        </div>
        <button
          className="logout-confirmation-close"
          type="button"
          aria-label="Close logout confirmation"
          onClick={onClose}
          disabled={isLoggingOut}
        >
          <X size={18} />
        </button>
        <h2 id="logout-confirmation-title">Log out?</h2>
        <p id="logout-confirmation-description">
          Are you sure you want to log out of your account?
        </p>
        {error && <p className="logout-confirmation-error" role="alert">{error}</p>}
        <div className="logout-confirmation-actions">
          <button
            type="button"
            className="logout-cancel-button"
            onClick={onClose}
            disabled={isLoggingOut}
          >
            Cancel
          </button>
          <button
            type="button"
            className="logout-confirm-button"
            onClick={handleConfirm}
            disabled={isLoggingOut}
          >
            {isLoggingOut ? "Logging out..." : "Log out"}
          </button>
        </div>
      </section>
    </div>
  );
}

export default LogoutConfirmationModal;
