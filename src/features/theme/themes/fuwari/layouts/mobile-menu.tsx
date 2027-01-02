import { Link } from "@tanstack/react-router";
import { LogOut, Settings, User as UserIcon, X } from "lucide-react";
import { useEffect, useRef } from "react";
import type { NavOption, UserInfo } from "@/features/theme/contract/layouts";
import { m } from "@/paraglide/messages";
import { ResearchLinks } from "./navbar";

interface MobileMenuProps {
  navOptions: Array<NavOption>;
  onClose: () => void;
  user?: UserInfo;
  logout: () => Promise<void>;
}

export function MobileMenu({
  navOptions,
  onClose,
  user,
  logout,
}: MobileMenuProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const panel = dialog.current!;
    panel.showModal();
    return () => panel.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      className="libre-menu"
      aria-label={m.common_open_menu()}
      onCancel={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="fuwari-card-base p-2 flex flex-col gap-1 shadow-xl ring-1 ring-black/5 dark:ring-white/10">
        <button
          type="button"
          aria-label={m.common_close()}
          onClick={onClose}
          className="absolute right-2 top-2 grid size-11 place-items-center"
        >
          <X size={18} />
        </button>
        <nav className="flex flex-col">
          <ResearchLinks navOptions={navOptions} onNavigate={onClose} />

          {user?.role === "admin" && (
            <Link
              to="/admin"
              onClick={onClose}
              className="flex items-center w-full px-4 py-2.5 text-sm font-medium rounded-lg transition-colors fuwari-text-75 hover:bg-(--fuwari-btn-regular-bg) hover:text-(--fuwari-primary) active:scale-[0.98]"
            >
              <Settings className="w-4 h-4 mr-3" />
              {m.profile_admin_dashboard_fuwari()}
            </Link>
          )}
        </nav>

        {/* Divider */}
        <div className="h-px bg-black/5 dark:bg-white/10 my-1 mx-2" />

        {/* User Section */}
        {user ? (
          <div className="px-2 pb-1">
            <div className="flex items-center gap-3 px-2 py-2">
              <div className="w-8 h-8 rounded-full overflow-hidden bg-(--fuwari-btn-regular-bg) shrink-0">
                {user.image ? (
                  <img
                    src={user.image}
                    alt={user.name}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="flex items-center justify-center w-full h-full">
                    <UserIcon size={14} className="fuwari-text-50" />
                  </div>
                )}
              </div>
              <div className="flex flex-col min-w-0 flex-1">
                <span className="text-sm font-medium truncate fuwari-text-90">
                  {user.name}
                </span>
                <Link
                  to="/profile"
                  onClick={onClose}
                  className="text-xs fuwari-text-50 hover:text-(--fuwari-primary) truncate"
                >
                  {m.profile_title()}
                </Link>
              </div>
              <button
                onClick={async () => {
                  await logout();
                  onClose();
                }}
                className="p-1.5 rounded-md hover:bg-black/5 dark:hover:bg-white/10 text-red-500 hover:text-red-600 transition-colors"
                aria-label={m.profile_logout_fuwari()}
              >
                <LogOut size={16} strokeWidth={1.5} />
              </button>
            </div>
          </div>
        ) : (
          <div className="p-2">
            <Link
              to="/login"
              onClick={onClose}
              className="flex items-center justify-center w-full px-4 py-2 text-sm font-medium rounded-lg transition-colors bg-(--fuwari-btn-regular-bg) text-(--fuwari-btn-content) hover:bg-(--fuwari-btn-regular-bg-hover) active:bg-(--fuwari-btn-regular-bg-active)"
            >
              <UserIcon size={16} className="mr-2" strokeWidth={1.5} />
              {m.nav_login_register()}
            </Link>
          </div>
        )}
      </div>
    </dialog>
  );
}
