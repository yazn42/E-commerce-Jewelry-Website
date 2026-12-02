export function getNotificationRoute(notification, role) {
  const userRole = (role || "").toLowerCase();
  const defaultRoute = "/admin";

  if (!notification) return defaultRoute;

  let targetRoute = "";

  // 1. Direct link if provided by backend
  if (notification.link && typeof notification.link === "string") {
    targetRoute = notification.link.trim();
  }

  // 2. Map by notification type
  if (!targetRoute && notification.type) {
    const type = String(notification.type).toLowerCase();
    switch (type) {
      case "order":
      case "orders":
        targetRoute = "/admin/orders";
        break;
      case "rental":
      case "rentals":
        targetRoute = "/admin/rentals";
        break;
      case "product":
      case "products":
        targetRoute = "/admin/products";
        break;
      case "category":
      case "categories":
        targetRoute = "/admin/categories";
        break;
      case "inventory":
      case "stock":
        targetRoute = "/admin/inventory";
        break;
      case "customer":
      case "customers":
        targetRoute = "/admin/customers";
        break;
      case "review":
      case "reviews":
        targetRoute = "/admin/reviews";
        break;
      case "coupon":
      case "coupons":
        targetRoute = "/admin/coupons";
        break;
      case "referral":
      case "referrals":
        targetRoute = "/admin/referrals";
        break;
      case "analytics":
        targetRoute = "/admin/analytics";
        break;
      case "admin-management":
      case "admins":
        targetRoute = "/admin/admin-management";
        break;
      default:
        break;
    }
  }

  // 3. Fallback inference from title and message
  if (!targetRoute) {
    const text = `${notification.title || ""} ${notification.message || ""}`.toLowerCase();
    if (text.includes("order")) {
      targetRoute = "/admin/orders";
    } else if (text.includes("rental")) {
      targetRoute = "/admin/rentals";
    } else if (text.includes("stock") || text.includes("inventory")) {
      targetRoute = "/admin/inventory";
    } else if (text.includes("review")) {
      targetRoute = "/admin/reviews";
    } else if (text.includes("referral")) {
      targetRoute = "/admin/referrals";
    } else if (text.includes("coupon")) {
      targetRoute = "/admin/coupons";
    } else if (text.includes("product")) {
      targetRoute = "/admin/products";
    } else if (text.includes("categor")) {
      targetRoute = "/admin/categories";
    } else if (text.includes("customer")) {
      targetRoute = "/admin/customers";
    } else if (text.includes("analytic")) {
      targetRoute = "/admin/analytics";
    } else if (text.includes("admin")) {
      targetRoute = "/admin/admin-management";
    }
  }

  if (!targetRoute) {
    targetRoute = defaultRoute;
  }

  // Normalize lower/upper casing for known routes
  const normalizedRoute = targetRoute.toLowerCase();

  // Role permissions check
  // SuperAdmin can access all admin routes
  if (userRole === "superadmin") {
    return targetRoute;
  }

  // Admin cannot access superadmin-only routes
  if (userRole === "admin") {
    if (
      normalizedRoute.startsWith("/admin/admin-management") ||
      normalizedRoute.startsWith("/admin/analytics")
    ) {
      return defaultRoute;
    }
    return targetRoute;
  }

  // Staff cannot access admin/superadmin-only routes
  if (userRole === "staff") {
    if (
      normalizedRoute.startsWith("/admin/admin-management") ||
      normalizedRoute.startsWith("/admin/analytics") ||
      normalizedRoute.startsWith("/admin/coupons") ||
      normalizedRoute.startsWith("/admin/profile")
    ) {
      return defaultRoute;
    }
    return targetRoute;
  }

  return defaultRoute;
}
