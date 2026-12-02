
import { useCallback, useEffect, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import {
  Gem,
  LayoutDashboard,
  ShoppingBag,
  Package,
  Users,
  Star,
  LogOut,
  Ticket,
  Gift,
  CalendarDays,
  Store,
} from "lucide-react";
import { useAuth } from "../../lib/AuthContext";
import { api, errorMessage } from "../../lib/api";
import LogoutConfirmationModal from "./LogoutConfirmationModal";
import "./Sidebar.css";

const NOTIFICATION_SECTIONS = ["orders", "reviews", "inventory", "rentals", "referrals"];

function getSectionForPath(pathname) {
  if (pathname.startsWith("/admin/orders")) return "orders";
  if (pathname.startsWith("/admin/reviews")) return "reviews";
  if (pathname.startsWith("/admin/inventory")) return "inventory";
  if (pathname.startsWith("/admin/rentals")) return "rentals";
  if (pathname.startsWith("/admin/referrals")) return "referrals";
  return null;
}

function getSeenStorageKey(userId, section) {
  return `jw_ecom_admin_seen_v2_${userId}_${section}`;
}

function hasSeenStorage(userId, section) {
  try {
    return localStorage.getItem(getSeenStorageKey(userId, section)) !== null;
  } catch {
    return false;
  }
}

function readSeenIds(userId, section) {
  try {
    return (localStorage.getItem(getSeenStorageKey(userId, section)) || "")
      .split(",")
      .filter(Boolean);
  } catch (err) {
    console.error(`Could not read seen ${section} notifications: ${errorMessage(err)}`);
    return [];
  }
}

function writeSeenIds(userId, section, ids) {
  try {
    localStorage.setItem(getSeenStorageKey(userId, section), ids.join(","));
  } catch (err) {
    console.error(`Could not save seen ${section} notifications: ${errorMessage(err)}`);
  }
}

async function getAllAdminOrders() {
  const firstPage = await api.get("/admin/orders?page=1&limit=100");
  const pages = Number(firstPage.pages) || 1;
  if (pages <= 1) return firstPage.orders || [];

  const remainingPages = await Promise.all(
    Array.from({ length: pages - 1 }, (_, index) =>
      api.get(`/admin/orders?page=${index + 2}&limit=100`)
    )
  );

  return [
    ...(firstPage.orders || []),
    ...remainingPages.flatMap((page) => page.orders || []),
  ];
}

const navItems = [
  {
    to: "/admin",
    label: "Dashboard",
    icon: LayoutDashboard,
    end: true,
  },

  {
    to: "/admin/admin-management",
    label: "Admin Management",
    icon: Users,
    superAdminOnly: true,
  },

  {
    to: "/admin/products",
    label: "Products",
    icon: Gem,
  },

  {
    to: "/admin/categories",
    label: "Categories",
    icon: Store,
  },
  

  {
    to: "/admin/orders",
    label: "Orders",
    icon: ShoppingBag,
    notificationSection: "orders",
  },

  {
    to: "/admin/inventory",
    label: "Inventory",
    icon: Package,
    notificationSection: "inventory",
  },

  {
    to: "/admin/customers",
    label: "Customers",
    icon: Users,
  },

  {
    to: "/admin/reviews",
    label: "Reviews",
    icon: Star,
    notificationSection: "reviews",
  },

  {
    to: "/admin/coupons",
    label: "Coupons",
    icon: Ticket,
    adminOnly: true,
  },
  {
  to: "/admin/referrals",
  label: "Referrals",
  icon: Gift,
  notificationSection: "referrals",
},
{
  to: "/admin/rentals",
  label: "Rentals",
  icon: CalendarDays,
  notificationSection: "rentals",
},

];


function Sidebar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const userRole = user?.role?.toLowerCase() ?? "";
  const userId = user?._id || user?.username;
  const [notificationCounts, setNotificationCounts] = useState({});
  const [showLogoutConfirmation, setShowLogoutConfirmation] = useState(false);

  const refreshNotifications = useCallback(async (isActive) => {
    if (!userId) return;

    const sources = userRole === "staff"
      ? [
          { key: "orders", section: "orders", load: () => api.get("/staff/orders/all?status=Order%20Placed") },
          { key: "reviews", section: "reviews", load: () => api.get("/staff/reviews?status=Pending") },
          { key: "appReviews", section: "reviews", load: () => api.get("/staff/app-reviews") },
          { key: "inventory", section: "inventory", load: () => api.get("/staff/inventory") },
          { key: "rentals", section: "rentals", load: () => api.get("/staff/rentals/all?status=Pending") },
          { key: "referrals", section: "referrals", load: () => api.get("/staff/referrals?status=Pending") },
        ]
      : [
          { key: "orders", section: "orders", load: getAllAdminOrders },
          { key: "reviews", section: "reviews", load: () => api.get("/admin/reviews?status=Pending") },
          { key: "appReviews", section: "reviews", load: () => api.get("/admin/app-reviews") },
          { key: "inventory", section: "inventory", load: () => api.get("/admin/inventory") },
          { key: "rentals", section: "rentals", load: () => api.get("/admin/rentals?status=Pending") },
          { key: "referrals", section: "referrals", load: () => api.get("/admin/referrals?status=Pending") },
        ];
    const results = await Promise.allSettled(
      sources.map((source) => source.load())
    );
    if (!isActive()) return;

    const responses = {};
    results.forEach((result, index) => {
      const { key, section } = sources[index];
      if (result.status === "fulfilled") {
        responses[key] = result.value;
      } else {
        console.error(`Could not load ${section} notifications: ${errorMessage(result.reason)}`);
      }
    });

    const currentIds = {};
    if (responses.orders) {
      const orders = userRole === "staff"
        ? responses.orders.orders || []
        : responses.orders;
      currentIds.orders = orders
        .filter((order) => order.orderStatus === "Order Placed")
        .map((order) => String(order._id));
    }
    if (responses.reviews) {
      currentIds.reviews = [
        ...(responses.reviews.reviews || []).map((review) => String(review._id)),
        ...(responses.appReviews?.reviews || [])
          .filter((review) => review.status === "Pending")
          .map((review) => `app-${review._id}`),
      ];
    } else if (responses.appReviews) {
      currentIds.reviews = (responses.appReviews.reviews || [])
        .filter((review) => review.status === "Pending")
        .map((review) => `app-${review._id}`);
    }
    if (responses.inventory) {
      const products = responses.inventory.inventory || [];
      const threshold = responses.inventory.summary?.threshold ?? 5;
      currentIds.inventory = products
        .filter((product) => product.stock >= 0 && product.stock <= threshold)
        .map((product) => String(product._id));
    }
    if (responses.rentals) {
      currentIds.rentals = (responses.rentals.rentals || [])
        .map((rental) => String(rental._id));
    }
    if (responses.referrals) {
      currentIds.referrals = (responses.referrals.referrals || [])
        .filter((referral) => referral.status === "Pending")
        .map((referral) => String(referral._id));
    }

    const activeSection = getSectionForPath(pathname);
    const updatedCounts = {};
    NOTIFICATION_SECTIONS.forEach((section) => {
      if (!currentIds[section]) return;

      const currentSet = new Set(currentIds[section]);

      // If the user is currently viewing this section, mark everything seen
      if (section === activeSection) {
        writeSeenIds(userId, section, currentIds[section]);
        updatedCounts[section] = 0;
        return;
      }

      // Fresh login / cleared storage: no seen data exists yet for this
      // user+section. Seed all current IDs as "seen" so that the badge
      // starts at 0 and only truly new items trigger it.
      if (!hasSeenStorage(userId, section)) {
        writeSeenIds(userId, section, currentIds[section]);
        updatedCounts[section] = 0;
        return;
      }

      const seenIds = readSeenIds(userId, section)
        .filter((id) => currentSet.has(id));
      writeSeenIds(userId, section, seenIds);
      const seenSet = new Set(seenIds);
      updatedCounts[section] = currentIds[section]
        .filter((id) => !seenSet.has(id)).length;
    });
    setNotificationCounts((currentCounts) => ({ ...currentCounts, ...updatedCounts }));
  }, [pathname, userId, userRole]);

  useEffect(() => {
    let active = true;
    const isActive = () => active;
    const loadNotifications = () => refreshNotifications(isActive);
    const intervalId = window.setInterval(loadNotifications, 60_000);

    loadNotifications();
    window.addEventListener("focus", loadNotifications);

    return () => {
      active = false;
      window.clearInterval(intervalId);
      window.removeEventListener("focus", loadNotifications);
    };
  }, [refreshNotifications]);

  const handleLogout = async () => {
    await logout();
    navigate("/admin/login", { replace: true });
  };

  return (
    <aside className="sidebar">

      {/* Logo */}
      <div className="sidebar-logo">
        <div className="sidebar-flower-icon" aria-hidden="true">
          <img
            src="/varnika-flower.png"
            alt="Varnika"
            className="sidebar-flower-img"
          />
        </div>

        <div className="sidebar-brand-text">
          <h2 className="sidebar-brand-title">VARNIKA</h2>
          <p className="sidebar-brand-sub">FINE JEWELLERY</p>
        </div>
      </div>


      {/* Navigation */}
      <nav className="sidebar-nav">

        <p className="nav-title">
          Main Menu
        </p>


        {navItems
          .filter(
            (item) =>
              (!item.superAdminOnly || userRole === "superadmin") &&
              (!item.adminOnly || userRole === "admin" || userRole === "superadmin")
          )
          .map(
            ({
              to,
              label,
              icon: Icon,
              end,
              notificationSection,
            }) => (

              <NavLink
                key={to}
                to={to}
                end={end}
                className={({ isActive }) =>
                  `nav-link${isActive ? " active" : ""}`
                }
              >

                <Icon
                  size={18}
                  strokeWidth={1.75}
                />

                <span className="nav-label">
                  {label}
                </span>
                {notificationSection &&
                  !(userRole === "staff" && ["reviews", "rentals", "referrals"].includes(notificationSection)) &&
                  notificationCounts[notificationSection] > 0 && (
                  <span className="nav-notification-badge" aria-label={`${notificationCounts[notificationSection]} new`}>
                    {notificationCounts[notificationSection]}
                  </span>
                )}

              </NavLink>

            )
          )}

      </nav>


      {/* Bottom */}
      <div className="sidebar-bottom">

        <button className="logout-btn" onClick={() => setShowLogoutConfirmation(true)}>

          <LogOut
            size={18}
            strokeWidth={1.75}
          />

          <span className="nav-label">
            Log out
          </span>

        </button>

      </div>

      {showLogoutConfirmation && (
        <LogoutConfirmationModal
          onClose={() => setShowLogoutConfirmation(false)}
          onConfirm={handleLogout}
        />
      )}

    </aside>
  );
}


export default Sidebar;