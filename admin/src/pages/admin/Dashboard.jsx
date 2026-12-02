import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../lib/AuthContext";
import { api, errorMessage, productImageUrl } from "../../lib/api";
import HeaderActions from "../../Components/admin/HeaderActions";
import { SkeletonBlock } from "../../Components/admin/AdminSkeleton";
import "./Dashboard.css";
import {
  Gem,
  Users,
  ShoppingBag,
  Wallet,
  AlertTriangle,
  CircleCheck,
  Star,
  CalendarDays,
  Tag,
} from "lucide-react";

function DashboardLoadingSkeleton({ isStaff }) {
  const statCount = isStaff ? 5 : 7;

  return (
    <div
      className={`dashboard dashboard-loading-page${isStaff ? "" : " admin-dashboard"}`}
      aria-busy="true"
      aria-label="Dashboard content loading"
    >
      <div className="dashboard-header">
        <div className="dashboard-loading-intro">
          <SkeletonBlock className="dashboard-loading-welcome" />
          <h1>Dashboard</h1>
          <SkeletonBlock className="dashboard-loading-subtitle" />
        </div>
        <HeaderActions />
      </div>

      <div className="stats-container dashboard-loading-stats">
        {Array.from({ length: statCount }, (_, index) => (
          <div className="stat-card dashboard-loading-stat" key={index}>
            <SkeletonBlock className="dashboard-loading-stat-icon" />
            <div className="stat-info">
              <SkeletonBlock className="dashboard-loading-stat-label" />
              <SkeletonBlock className="dashboard-loading-stat-value" />
              {!isStaff && <SkeletonBlock className="dashboard-loading-stat-detail" />}
            </div>
          </div>
        ))}
      </div>

      <div className={`dashboard-grid dashboard-loading-grid${isStaff ? "" : " admin-dashboard-grid"}`}>
        {Array.from({ length: 2 }, (_, cardIndex) => (
          <section className={`dashboard-card dashboard-loading-card${cardIndex === 1 ? " orders-card" : ""}`} key={cardIndex}>
            <div className="card-header">
              <div className="dashboard-loading-card-title">
                <SkeletonBlock className="dashboard-loading-heading" />
                <SkeletonBlock className="dashboard-loading-card-description" />
              </div>
              <SkeletonBlock className="dashboard-loading-card-icon" />
            </div>

            <div className={cardIndex === 0 ? "stock-list" : "orders-list"}>
              {Array.from({ length: isStaff ? 4 : 6 }, (_, rowIndex) => (
                cardIndex === 0 ? (
                  <div className="stock-item dashboard-loading-row" key={rowIndex}>
                    <SkeletonBlock className="dashboard-loading-row-icon" />
                    <div className="dashboard-loading-row-copy">
                      <SkeletonBlock className="dashboard-loading-primary-line" />
                      <SkeletonBlock className="dashboard-loading-secondary-line" />
                    </div>
                    <SkeletonBlock className="dashboard-loading-badge" />
                  </div>
                ) : (
                  <div className="order-item dashboard-loading-order" key={rowIndex}>
                    <div className="order-row">
                      <div className="dashboard-loading-order-id">
                        <SkeletonBlock className="dashboard-loading-primary-line" />
                        <SkeletonBlock className="dashboard-loading-secondary-line" />
                      </div>
                      <SkeletonBlock className="dashboard-loading-order-product" />
                      {!isStaff && <SkeletonBlock className="dashboard-loading-order-amount" />}
                      <SkeletonBlock className="dashboard-loading-badge" />
                    </div>
                  </div>
                )
              ))}
            </div>

            <SkeletonBlock className="dashboard-loading-footer" />
          </section>
        ))}
      </div>
      <span className="dashboard-loading-status" role="status">Loading dashboard content</span>
    </div>
  );
}

function createProductImageMap(products) {
  return Object.fromEntries(
    (Array.isArray(products) ? products : [])
      .map((product) => [
        String(product._id),
        productImageUrl(product.images?.[0]) || productImageUrl(product.image),
      ])
      .filter(([, image]) => image)
  );
}

function LowStockEmptyState({ compact = false }) {
  return (
    <div className={`stock-empty-state${compact ? " is-compact" : ""}`} role="status">
      <span className="stock-empty-icon">
        <CircleCheck size={22} strokeWidth={1.8} />
      </span>
      <div>
        <strong>All stocked up!</strong>
        <p>No low-stock products need attention right now.</p>
      </div>
    </div>
  );
}

function NoLowStockMessage({ productCount, compact = false }) {
  if (productCount > 0) {
    return <LowStockEmptyState compact={compact} />;
  }

  return <p className="subtitle">No low-stock products.</p>;
}

function Dashboard() {
  const { user } = useAuth();
  const isStaff = user?.role?.toLowerCase() === "staff";
  const navigate = useNavigate();
  const [dashboard, setDashboard] = useState(null);
  const [staffTasks, setStaffTasks] = useState(null);
  const [staffOrders, setStaffOrders] = useState([]);
  const [lowStockProducts, setLowStockProducts] = useState([]);
  const [inventoryProductCount, setInventoryProductCount] = useState(null);
  const [productImages, setProductImages] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [couponsStats, setCouponsStats] = useState(null);

  useEffect(() => {
    let cancelled = false;

    const loadDashboard = async () => {
      setLoading(true);
      setError("");
      try {
        if (isStaff) {
          const [taskData, ordersData, inventoryData, catalogProducts] = await Promise.all([
            api.get("/staff/dashboard"),
            api.get("/staff/orders/all").catch(() => api.get("/staff/orders/queue")),
            api.get("/staff/inventory"),
            api.get("/products").catch(() => []),
          ]);
          if (cancelled) return;
          setStaffTasks(taskData.tasks);
          const rawOrders = ordersData.orders || ordersData.queue || [];
          const sortedOrders = [...rawOrders].sort(
            (a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0)
          );
          setStaffOrders(sortedOrders);
          setProductImages(createProductImageMap(catalogProducts));
          setInventoryProductCount(inventoryData.totalProducts ?? inventoryData.inventory?.length ?? 0);
          setLowStockProducts(
            (inventoryData.inventory || []).filter((product) => product.stock <= 5)
          );
        } else {
          const [dashboardData, inventoryData, catalogProducts, couponsData] = await Promise.all([
            api.get("/admin/dashboard"),
            api.get("/admin/inventory?lowStock=true"),
            api.get("/products").catch(() => []),
            api.get("/admin/coupons").catch(() => null),
          ]);
          if (cancelled) return;
          setDashboard(dashboardData);
          setProductImages(createProductImageMap(catalogProducts));
          setInventoryProductCount(inventoryData.summary?.totalProducts ?? 0);
          setLowStockProducts(
            (inventoryData?.inventory || []).filter((product) => product.isLowStock)
          );

          if (couponsData) {
            const rawList = couponsData.coupons || couponsData || [];
            if (Array.isArray(rawList)) {
              const now = new Date();
              const activeCount = rawList.filter((coupon) => {
                if (coupon.isActive === false || coupon.status === "Inactive") return false;
                const expiry = coupon.validUntil || coupon.expiryDate;
                if (expiry) {
                  const endOfDay = new Date(expiry);
                  if (typeof expiry === "string" && expiry.length <= 10) {
                    endOfDay.setHours(23, 59, 59, 999);
                  }
                  if (endOfDay < now) return false;
                }
                const usageLimit = coupon.usageLimit;
                const used = Number(coupon.usedCount || coupon.used || 0);
                if (usageLimit != null && usageLimit !== "" && used >= Number(usageLimit)) {
                  return false;
                }
                return true;
              }).length;

              setCouponsStats({
                activeCoupons: activeCount,
                totalCoupons: rawList.length,
              });
            }
          }
        }
      } catch (err) {
        if (!cancelled) setError(errorMessage(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    loadDashboard();
    return () => {
      cancelled = true;
    };
  }, [isStaff]);

  const stats = [
    {
      title: "Total Revenue",
      value: dashboard ? `₹${(dashboard.revenue?.totalRevenue || 0).toLocaleString("en-IN")}` : "—",
      icon: Wallet,
      description: "Overall revenue",
    },
    {
      title: "Total Orders",
      value: dashboard?.orders?.totalOrders ?? "—",
      icon: ShoppingBag,
      description: "Orders received",
    },
    {
      title: "Total Products",
      value: dashboard?.inventory?.totalProducts ?? "—",
      icon: Gem,
      description: "Jewelry products",
    },
    {
      title: "Total Customers",
      value: dashboard?.customers?.totalCustomers ?? "—",
      icon: Users,
      description: "Registered customers",
    },
    {
      title: "Total Reviews",
      value: dashboard?.reviews?.totalReviews ?? "—",
      icon: Star,
      description: "Customer feedback",
    },
    {
      title: "Active Rentals",
      value: dashboard?.rentals?.activeRentals ?? "—",
      icon: CalendarDays,
      description: `${dashboard?.rentals?.pendingRentals ?? "—"} pending`,
    },
    {
      title: "Active Coupons",
      value: couponsStats ? couponsStats.activeCoupons : (dashboard?.coupons?.activeCoupons ?? "—"),
      icon: Tag,
      description: `${couponsStats ? couponsStats.totalCoupons : (dashboard?.coupons?.totalCoupons ?? "—")} total coupons`,
    },
  ];

  // Recent orders
  const recentOrders = (dashboard?.recentOrders || []).map((order) => ({
    id: `#${String(order._id).slice(-6)}`,
    customer: order.userId?.name || "Unknown customer",
    product: order.items?.[0]?.productName || "—",
    amount: `₹${(order.totalAmount || 0).toLocaleString("en-IN")}`,
    status: order.orderStatus || "Order Placed",
  }));
  const visibleRecentOrders = recentOrders.slice(0, 10);
  const visibleLowStockProducts = lowStockProducts.slice(0, 10);
  const hasNoLowStockProducts = lowStockProducts.length === 0;
  const shouldCompactStockCard =
    hasNoLowStockProducts && inventoryProductCount > 0;

  // Recent approved customer reviews only — pending/rejected reviews stay in the moderation queue.
  const recentReviews = (dashboard?.recentProductReviews || [])
    .filter((review) => String(review.status || "Approved") === "Approved")
    .slice(0, 5)
    .map((review) => ({
      id: review._id,
      customer: review.customerId?.name || review.customerId?.email || "Customer",
      product: review.productId?.name || "Product",
      image:
        productImageUrl(review.productId?.image) ||
        productImageUrl(review.productId?.images?.[0]) ||
        productImages[String(review.productId?._id)] ||
        null,
      rating: review.rating,
      review: review.comment,
      createdAt: review.createdAt,
    }));

  const recentAppReviews = (dashboard?.recentAppReviews || [])
    .filter((review) => String(review.status || "Approved") === "Approved")
    .slice(0, 5)
    .map((review) => ({
      id: review._id,
      customer: review.customerId?.name || review.customerId?.email || "Customer",
      rating: review.rating,
      review: review.comment,
      createdAt: review.createdAt,
    }));

  if (loading) {
    return <DashboardLoadingSkeleton isStaff={isStaff} />;
  }

  if (isStaff) {
    const taskStats = [
      ["Orders to pack", staffTasks?.ordersToPackCount ?? "—"],
      ["Orders in transit", staffTasks?.ordersInTransitCount ?? "—"],
      ["Rentals to hand over", staffTasks?.rentalsToHandoverCount ?? "—"],
      ["Rentals currently out", staffTasks?.rentalsOutCount ?? "—"],
      ["Low-stock products", staffTasks?.lowStockCount ?? "—"],
    ];

    return (
      <div className="dashboard">
        <div className="dashboard-header">
          <div>
            <p className="welcome">Welcome back, {user?.name || "Staff"}</p>
            <h1>Dashboard</h1>
            <p className="subtitle">Your operational work queues and stock alerts.</p>
          </div>
          <HeaderActions />
        </div>

        {error && <p className="subtitle" role="alert">{error}</p>}

        <div className="stats-container">
          {taskStats.map(([title, value]) => (
            <div className="stat-card" key={title}>
              <div className="stat-icon"><ShoppingBag size={22} strokeWidth={1.75} /></div>
              <div className="stat-info"><p>{title}</p><h2>{value}</h2></div>
            </div>
          ))}
        </div>

        <div className="dashboard-grid staff-dashboard-grid">
          <div className={`dashboard-card${shouldCompactStockCard ? " stock-card-no-alerts" : ""}`}>
            <div className="card-header">
              <div><h2>Low Stock Products</h2><p>Products that need attention</p></div>
              <span className="card-icon"><AlertTriangle size={17} strokeWidth={1.75} /></span>
            </div>
            <div className="stock-list">
              {lowStockProducts.slice(0, 10).map((product) => (
                (() => {
                  const image = productImageUrl(product.image) || productImages[String(product._id)];
                  return (
                    <div className="stock-item" key={product._id}>
                      <div className={`product-icon${image ? " has-product-image" : ""}`}>
                        {image ? <img src={image} alt="" /> : <Gem size={17} strokeWidth={1.75} />}
                      </div>
                      <div className="product-info"><h3>{product.name}</h3><p>Only {product.stock} left</p></div>
                      <span className="badge low-stock">Low Stock</span>
                    </div>
                  );
                })()
              ))}
              {!loading && hasNoLowStockProducts && (
                <NoLowStockMessage
                  productCount={inventoryProductCount}
                  compact={shouldCompactStockCard}
                />
              )}
            </div>
            <button type="button" className="dashboard-view-more" onClick={() => navigate("/admin/inventory")}>View inventory</button>
          </div>

          <div className="dashboard-card orders-card">
            <div className="card-header">
              <div><h2>Orders to Fulfil</h2><p>Open packing and delivery tasks</p></div>
              <span className="card-icon"><ShoppingBag size={17} strokeWidth={1.75} /></span>
            </div>
            <div className="orders-list">
              <div className="order-row orders-list-header">
                <span>Order</span>
                <span>Items</span>
                <span>Amount</span>
                <span>Status</span>
              </div>
              {staffOrders.slice(0, 10).map((order) => (
                <div className="order-item" key={order._id}>
                  <div className="order-row">
                    <div className="order-id"><strong>#{String(order._id).slice(-6)}</strong><span>{order.userId?.name || "Customer"}</span></div>
                    <div className="order-product">
                      {order.totalItems ?? (order.items?.reduce((sum, item) => sum + (item.quantity || 0), 0) || 0)} item(s)
                    </div>
                    <div className="order-amount">₹{Number(order.totalAmount || 0).toLocaleString("en-IN")}</div>
                    <span className={`status ${String(order.orderStatus).toLowerCase().replace(" ", "-")}`}>{order.orderStatus}</span>
                  </div>
                </div>
              ))}
              {!loading && staffOrders.length === 0 && <p className="subtitle">No orders in the fulfillment queue.</p>}
            </div>
            <button type="button" className="dashboard-view-more" onClick={() => navigate("/admin/orders")}>View orders</button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="dashboard admin-dashboard">
      {error && <p className="subtitle">{error}</p>}

      {/* Header */}
      <div className="dashboard-header">
        <div>
          <p className="welcome">Welcome back, {user?.name || "Admin"}</p>
          <h1>Dashboard</h1>
          <p className="subtitle">
            Here is what is happening with your jewelry store.
          </p>
        </div>
        <HeaderActions />
      </div>


      {/* Statistics */}
      <div className="stats-container">
        {stats.map((stat) => {
          const Icon = stat.icon;
          return (
            <div className="stat-card" key={stat.title}>
              <div className="stat-icon">
                <Icon size={22} strokeWidth={1.75} />
              </div>

              <div className="stat-info">
                <p>{stat.title}</p>
                <h2>{stat.value}</h2>
                <span>{stat.description}</span>
              </div>
            </div>
          );
        })}
      </div>


      {/* Low Stock + Recent Orders */}
      <div className="dashboard-grid admin-dashboard-grid">

        {/* Low Stock */}
        <div className={`dashboard-card${shouldCompactStockCard ? " stock-card-no-alerts" : ""}`}>
          <div className="card-header">
            <div>
              <h2>Low Stock Products</h2>
              <p>Products that need attention</p>
            </div>

            <span className="card-icon">
              <AlertTriangle size={17} strokeWidth={1.75} />
            </span>
          </div>

          <div className="stock-list">
            {visibleLowStockProducts.map((product) => {
              const image = productImageUrl(product.image) || productImages[String(product._id)];
              return (
                <div className="stock-item" key={product._id}>
                  <div className={`product-icon${image ? " has-product-image" : ""}`}>
                    {image ? <img src={image} alt="" /> : <Gem size={17} strokeWidth={1.75} />}
                  </div>

                  <div className="product-info">
                    <h3>{product.name}</h3>
                    <p>Only {product.stock} left</p>
                  </div>

                  <span className="badge low-stock">Low Stock</span>
                </div>
              );
            })}
            {hasNoLowStockProducts && (
              <NoLowStockMessage
                productCount={inventoryProductCount}
                compact={shouldCompactStockCard}
              />
            )}
          </div>

          <button
            type="button"
            className="dashboard-view-more"
            onClick={() => navigate("/admin/inventory")}
          >
            View more
          </button>
        </div>


        {/* Recent Orders */}
        <div className="dashboard-card orders-card">
          <div className="card-header">
            <div>
              <h2>Recent Orders</h2>
              <p>Latest customer orders</p>
            </div>

            <span className="card-icon">
              <ShoppingBag size={17} strokeWidth={1.75} />
            </span>
          </div>

          <div className="orders-list">
            <div className="order-row orders-list-header">
              <span>Order</span>
              <span>Product</span>
              <span>Amount</span>
              <span>Status</span>
            </div>

            {visibleRecentOrders.map((order) => (
              <div className="order-item" key={order.id}>
                <div className="order-row">
                  <div className="order-id">
                    <strong>{order.id}</strong>
                    <span>{order.customer}</span>
                  </div>

                  <div className="order-product">{order.product}</div>

                  <div className="order-amount">{order.amount}</div>

                  <span
                    className={`status ${order.status
                      .toLowerCase()
                      .replace(" ", "-")}`}
                  >
                    {order.status}
                  </span>
                </div>
              </div>
            ))}
          </div>

          <button
            type="button"
            className="dashboard-view-more"
            onClick={() => navigate("/admin/orders")}
          >
            View more
          </button>
        </div>

      </div>


      {/* Recent Reviews */}
      <div className="dashboard-card reviews-card">
        <div className="card-header">
          <div>
            <h2>Recent Reviews</h2>
            <p>Latest customer feedback</p>
          </div>

          <span className="card-icon">
            <Star size={17} strokeWidth={1.75} />
          </span>
        </div>

        <div className="reviews-sections">
          <div className="reviews-section">
            <h3 className="reviews-section-header">Product Reviews</h3>
            <div className="reviews-list">
              {recentReviews.length === 0 ? (
                <p className="dashboard-empty">No approved product reviews yet.</p>
              ) : (
                recentReviews.map((review) => (
                  <div className="review-item" key={review.id}>
                    <div className="review-product">
                      {review.image ? (
                        <img
                          src={review.image}
                          alt={review.product}
                          className="review-product-image"
                        />
                      ) : (
                        <div className="review-product-image review-product-placeholder">
                          <Gem size={22} strokeWidth={1.5} />
                        </div>
                      )}

                      <div className="review-details">
                        <div className="review-top">
                          <div className="review-customer-block">
                            <h3>{review.customer}</h3>
                            <p>{review.product}</p>
                          </div>

                          <div className="review-meta-row">
                            <span className="review-meta-date">
                              {review.createdAt
                                ? new Date(review.createdAt).toLocaleDateString("en-GB", {
                                    day: "2-digit",
                                    month: "short",
                                    year: "numeric",
                                  })
                                : "—"}
                            </span>
                            <div className="rating" aria-label={`${review.rating} out of 5 stars`}>
                              {Array.from({ length: 5 }).map((_, index) => (
                                <Star
                                  key={index}
                                  size={15}
                                  strokeWidth={1.75}
                                  fill={index < review.rating ? "currentColor" : "none"}
                                />
                              ))}
                            </div>
                          </div>
                        </div>

                        <p className="review-text">&ldquo;{review.review}&rdquo;</p>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="reviews-section">
            <h3 className="reviews-section-header">App Reviews</h3>
            <div className="reviews-list">
              {recentAppReviews.length === 0 ? (
                <p className="dashboard-empty">No approved app reviews yet.</p>
              ) : (
                recentAppReviews.map((review) => (
                  <div className="review-item" key={review.id}>
                    <div className="review-details">
                      <div className="review-top">
                        <div className="review-customer-block">
                          <h3>{review.customer}</h3>
                        </div>

                        <div className="review-meta-row">
                          <span className="review-meta-date">
                            {review.createdAt
                              ? new Date(review.createdAt).toLocaleDateString("en-GB", {
                                  day: "2-digit",
                                  month: "short",
                                  year: "numeric",
                                })
                              : "—"}
                          </span>
                          <div className="rating" aria-label={`${review.rating} out of 5 stars`}>
                            {Array.from({ length: 5 }).map((_, index) => (
                              <Star
                                key={index}
                                size={15}
                                strokeWidth={1.75}
                                fill={index < review.rating ? "currentColor" : "none"}
                              />
                            ))}
                          </div>
                        </div>
                      </div>

                      <p className="review-text">&ldquo;{review.review}&rdquo;</p>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        <button
          type="button"
          className="dashboard-view-more"
          onClick={() => navigate("/admin/reviews")}
        >
          View more
        </button>
      </div>
    </div>
  );
}

export default Dashboard;
