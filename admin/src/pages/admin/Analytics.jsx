import { useEffect, useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer
} from "recharts";
import { api, errorMessage, productImageUrl } from "../../lib/api";
import { SkeletonBlock } from "../../Components/admin/AdminSkeleton";
import BackButton from "../../Components/admin/BackButton";
import AdminFilterDropdown from "../../Components/admin/AdminFilterDropdown";
import "./Analytics.css";
import { Package, IndianRupee, TrendingUp, Users, AlertCircle, XCircle } from "lucide-react";

async function getAllAdminOrders() {
  const firstPage = await api.get("/admin/orders?page=1&limit=100");
  const pages = Number(firstPage.pages) || 1;
  if (pages <= 1) return firstPage.orders || firstPage || [];

  const remainingPages = await Promise.all(
    Array.from({ length: pages - 1 }, (_, index) =>
      api.get(`/admin/orders?page=${index + 2}&limit=100`)
    )
  );

  return [
    ...(firstPage.orders || firstPage || []),
    ...remainingPages.flatMap((page) => page.orders || page || []),
  ];
}

function StatCard({ title, value, icon: Icon, currentMonthValue, prevMonthValue, loading }) {
  const percentChange = prevMonthValue > 0 
    ? ((currentMonthValue - prevMonthValue) / prevMonthValue) * 100 
    : (currentMonthValue > 0 ? 100 : 0);

  return (
    <div className="analytics-stat-card">
      <div className="analytics-stat-card-header">
        <div className="analytics-stat-card-icon">
          <Icon size={22} strokeWidth={1.75} />
        </div>
      </div>
      <div className="analytics-stat-card-body">
        <h3>{title}</h3>
        {loading ? (
          <SkeletonBlock height="28px" width="70%" />
        ) : (
          <div className="analytics-stat-card-value-row">
            <h2>{value}</h2>
          </div>
        )}
        {!loading && (
          <div className="analytics-stat-card-footer">
            {prevMonthValue === 0 && currentMonthValue === 0 ? (
              <span className="analytics-stat-subtext">No data this month</span>
            ) : (
              <>
                <span className={`analytics-stat-percent ${percentChange >= 0 ? "positive" : "negative"}`}>
                  {percentChange >= 0 ? "+" : ""}{percentChange.toFixed(1)}%
                </span>
                <span className="analytics-stat-subtext"> vs last month</span>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default function Analytics() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [orders, setOrders] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [products, setProducts] = useState([]);

  const [salesPeriod, setSalesPeriod] = useState("month");
  const [bestSellingPeriod, setBestSellingPeriod] = useState("month");

  const handleBack = () => {
    if (window.history.length > 1) {
      navigate(-1);
    } else {
      navigate("/admin");
    }
  };

  useEffect(() => {
    let cancelled = false;
    const loadData = async () => {
      setLoading(true);
      setError("");
      try {
        const [ordersData, customersData, productsData] = await Promise.all([
          getAllAdminOrders(),
          api.get("/admin/customers"),
          api.get("/products"),
        ]);
        if (!cancelled) {
          setOrders(Array.isArray(ordersData) ? ordersData : []);
          setCustomers(Array.isArray(customersData) ? customersData : []);
          setProducts(Array.isArray(productsData) ? productsData : []);
        }
      } catch (err) {
        if (!cancelled) setError(errorMessage(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    loadData();
    return () => { cancelled = true; };
  }, []);

  const stats = useMemo(() => {
    const now = new Date();
    const currentMonth = now.getMonth();
    const currentYear = now.getFullYear();
    const previousMonthDate = new Date(currentYear, currentMonth - 1, 1);
    const previousMonth = previousMonthDate.getMonth();
    const previousYear = previousMonthDate.getFullYear();

    const isCurrentMonth = (dateStr) => {
      const d = new Date(dateStr);
      return d.getMonth() === currentMonth && d.getFullYear() === currentYear;
    };
    const isPreviousMonth = (dateStr) => {
      const d = new Date(dateStr);
      return d.getMonth() === previousMonth && d.getFullYear() === previousYear;
    };

    const s = {
      totalOrders: { all: 0, current: 0, prev: 0 },
      revenue: { all: 0, current: 0, prev: 0 },
      productsSold: { all: 0, current: 0, prev: 0 },
      customers: { all: 0, current: 0, prev: 0 },
      pending: { all: 0, current: 0, prev: 0 },
      cancelled: { all: 0, current: 0, prev: 0 },
    };

    const validRevenueStatuses = ["Order Placed", "Confirmed", "Processing", "Shipped", "Delivered"];
    const pendingStatuses = ["Order Placed", "Confirmed", "Processing"];

    orders.forEach(order => {
      const isCurrent = isCurrentMonth(order.createdAt);
      const isPrev = isPreviousMonth(order.createdAt);
      const amount = order.totalAmount ?? order.finalAmount ?? 0;

      s.totalOrders.all++;
      if (isCurrent) s.totalOrders.current++;
      if (isPrev) s.totalOrders.prev++;

      if (validRevenueStatuses.includes(order.orderStatus)) {
        s.revenue.all += amount;
        if (isCurrent) s.revenue.current += amount;
        if (isPrev) s.revenue.prev += amount;

        const items = order.items || [];
        items.forEach(item => {
          const qty = Number(item.quantity) || 0;
          s.productsSold.all += qty;
          if (isCurrent) s.productsSold.current += qty;
          if (isPrev) s.productsSold.prev += qty;
        });
      }

      if (pendingStatuses.includes(order.orderStatus)) {
        s.pending.all++;
        if (isCurrent) s.pending.current++;
        if (isPrev) s.pending.prev++;
      }

      if (order.orderStatus === "Cancelled") {
        s.cancelled.all++;
        if (isCurrent) s.cancelled.current++;
        if (isPrev) s.cancelled.prev++;
      }
    });

    customers.forEach(customer => {
      const isCurrent = isCurrentMonth(customer.createdAt);
      const isPrev = isPreviousMonth(customer.createdAt);

      s.customers.all++;
      if (isCurrent) s.customers.current++;
      if (isPrev) s.customers.prev++;
    });

    return s;
  }, [orders, customers]);

  const salesChartData = useMemo(() => {
    if (!orders.length) return [];
    
    // Filter out cancelled orders for revenue charts
    const validOrders = orders.filter(o => o.orderStatus !== "Cancelled");
    
    const dataMap = {};
    validOrders.forEach(order => {
      const date = new Date(order.createdAt);
      let key = "";
      let label = "";

      if (salesPeriod === "day") {
        // Group by day for the last 30 days
        const thirtyDaysAgo = new Date();
        thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
        if (date < thirtyDaysAgo) return;
        key = date.toISOString().split("T")[0];
        label = date.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
      } else if (salesPeriod === "week") {
        // Group by ISO week year-week
        const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
        d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay()||7));
        const yearStart = new Date(Date.UTC(d.getUTCFullYear(),0,1));
        const weekNo = Math.ceil(( ( (d - yearStart) / 86400000) + 1)/7);
        key = `${d.getUTCFullYear()}-W${weekNo.toString().padStart(2, '0')}`;
        label = `Week ${weekNo}, ${d.getUTCFullYear()}`;
      } else if (salesPeriod === "month") {
        key = `${date.getFullYear()}-${(date.getMonth() + 1).toString().padStart(2, '0')}`;
        label = date.toLocaleDateString("en-GB", { month: "short", year: "numeric" });
      } else if (salesPeriod === "year") {
        key = `${date.getFullYear()}`;
        label = key;
      }

      if (!dataMap[key]) {
        dataMap[key] = { key, label, revenue: 0, orders: 0, timestamp: date.getTime() };
      }
      dataMap[key].revenue += (order.totalAmount ?? order.finalAmount ?? 0);
      dataMap[key].orders += 1;
    });

    return Object.values(dataMap).sort((a, b) => {
      if (salesPeriod === "week" || salesPeriod === "month" || salesPeriod === "year" || salesPeriod === "day") {
        return a.key.localeCompare(b.key);
      }
      return a.timestamp - b.timestamp;
    });
  }, [orders, salesPeriod]);

  const bestSellingProducts = useMemo(() => {
    if (!orders.length || !products.length) return [];
    
    const now = new Date();
    let startDate = new Date(0);
    
    if (bestSellingPeriod === "today") {
      startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    } else if (bestSellingPeriod === "week") {
      startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay());
    } else if (bestSellingPeriod === "month") {
      startDate = new Date(now.getFullYear(), now.getMonth(), 1);
    } else if (bestSellingPeriod === "year") {
      startDate = new Date(now.getFullYear(), 0, 1);
    }

    const productSales = {};
    const validOrders = orders.filter(o => o.orderStatus !== "Cancelled" && new Date(o.createdAt) >= startDate);
    
    let totalUnitsSold = 0;

    validOrders.forEach(order => {
      const items = order.items || [];
      items.forEach(item => {
        const id = String(item.productId || item._id || ""); // normalize ObjectId to string
        if (!id) return;
        if (!productSales[id]) {
          productSales[id] = { quantity: 0, revenue: 0 };
        }
        const qty = Number(item.quantity) || 0;
        productSales[id].quantity += qty;
        productSales[id].revenue += qty * (Number(item.price) || 0);
        totalUnitsSold += qty;
      });
    });

    const ranked = Object.entries(productSales)
      .map(([id, data]) => {
        const product = products.find(p => String(p._id) === id || String(p.id) === id);
        return {
          id,
          name: product?.name || "Unknown Product",
          image: product?.images?.[0] ? productImageUrl(product.images[0]) : null,
          quantity: data.quantity,
          revenue: data.revenue,
          percent: totalUnitsSold > 0 ? (data.quantity / totalUnitsSold) * 100 : 0
        };
      })
      .sort((a, b) => b.quantity - a.quantity)
      .slice(0, 5); // Top 5

    return ranked;
  }, [orders, products, bestSellingPeriod]);

  const formatCurrency = (val) => `₹${val.toLocaleString("en-IN")}`;

  return (
    <div className="analytics-page dashboard">
      <div className="dashboard-header">
        <div className="analytics-header-left">
          <BackButton onClick={handleBack}>Back</BackButton>
          <div>
            <h1>Analytics Dashboard</h1>
            <p>Key statistics and performance metrics.</p>
          </div>
        </div>
      </div>
      
      {error && <p className="analytics-error" role="alert">{error}</p>}

      <div className="analytics-stats-grid">
        <StatCard
          title="Total Orders"
          value={stats.totalOrders.all.toLocaleString()}
          icon={Package}
          currentMonthValue={stats.totalOrders.current}
          prevMonthValue={stats.totalOrders.prev}
          loading={loading}
        />
        <StatCard
          title="Total Sales Revenue"
          value={formatCurrency(stats.revenue.all)}
          icon={IndianRupee}
          currentMonthValue={stats.revenue.current}
          prevMonthValue={stats.revenue.prev}
          loading={loading}
        />
        <StatCard
          title="Total Products Sold"
          value={stats.productsSold.all.toLocaleString()}
          icon={TrendingUp}
          currentMonthValue={stats.productsSold.current}
          prevMonthValue={stats.productsSold.prev}
          loading={loading}
        />
        <StatCard
          title="Total Customers"
          value={stats.customers.all.toLocaleString()}
          icon={Users}
          currentMonthValue={stats.customers.current}
          prevMonthValue={stats.customers.prev}
          loading={loading}
        />
        <StatCard
          title="Pending Orders"
          value={stats.pending.all.toLocaleString()}
          icon={AlertCircle}
          currentMonthValue={stats.pending.current}
          prevMonthValue={stats.pending.prev}
          loading={loading}
        />
        <StatCard
          title="Cancelled Orders"
          value={stats.cancelled.all.toLocaleString()}
          icon={XCircle}
          currentMonthValue={stats.cancelled.current}
          prevMonthValue={stats.cancelled.prev}
          loading={loading}
        />
      </div>

      <div className="analytics-charts-row">
        <div className="analytics-chart-card sales-chart">
          <div className="analytics-card-header">
            <h3>Sales Performance</h3>
            <AdminFilterDropdown
              value={salesPeriod}
              onChange={setSalesPeriod}
              className="analytics-period-select"
              options={[
                { value: "day", label: "Day-wise (Last 30 days)" },
                { value: "week", label: "Week-wise" },
                { value: "month", label: "Month-wise" },
                { value: "year", label: "Year-wise" },
              ]}
            />
          </div>
          <div className="analytics-chart-body">
            {loading ? (
              <SkeletonBlock height="100%" width="100%" />
            ) : salesChartData.length === 0 ? (
              <div className="analytics-empty">No sales data available for this period.</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={salesChartData} margin={{ top: 10, right: 10, left: 0, bottom: 20 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--dash-border)" />
                  <XAxis 
                    dataKey="label" 
                    axisLine={false} 
                    tickLine={false} 
                    tick={{ fontSize: 12, fill: "var(--dash-text-secondary)" }}
                    dy={10}
                  />
                  <YAxis 
                    yAxisId="left"
                    axisLine={false} 
                    tickLine={false} 
                    tick={{ fontSize: 12, fill: "var(--dash-text-secondary)" }}
                    tickFormatter={(val) => `₹${val.toLocaleString("en-IN")}`}
                  />
                  <YAxis 
                    yAxisId="right"
                    orientation="right"
                    axisLine={false} 
                    tickLine={false} 
                    tick={{ fontSize: 12, fill: "var(--dash-text-secondary)" }}
                  />
                  <Tooltip 
                    contentStyle={{ 
                      borderRadius: '8px', 
                      border: '1px solid #E6E1D8', 
                      boxShadow: '0 4px 12px rgba(23, 74, 58, 0.08)',
                      backgroundColor: '#FFFFFF',
                      color: '#252820',
                      fontFamily: 'Inter, sans-serif'
                    }}
                    formatter={(value, name) => [
                      name === 'Revenue' ? formatCurrency(value) : value, 
                      name
                    ]}
                  />
                  <Legend wrapperStyle={{ paddingTop: '20px' }} />
                  <Bar yAxisId="left" dataKey="revenue" name="Revenue" fill="#174A3A" radius={[4, 4, 0, 0]} maxBarSize={50} />
                  <Bar yAxisId="right" dataKey="orders" name="Orders" fill="#C9A469" radius={[4, 4, 0, 0]} maxBarSize={50} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="analytics-chart-card top-products">
          <div className="analytics-card-header">
            <h3>Best-Selling Products</h3>
            <AdminFilterDropdown
              value={bestSellingPeriod}
              onChange={setBestSellingPeriod}
              className="analytics-period-select"
              options={[
                { value: "today", label: "Today" },
                { value: "week", label: "This Week" },
                { value: "month", label: "This Month" },
                { value: "year", label: "This Year" },
                { value: "all", label: "All Time" },
              ]}
            />
          </div>
          <div className="analytics-products-list">
            {loading ? (
              Array.from({ length: 5 }).map((_, i) => (
                <div key={i} style={{ marginBottom: 12 }}><SkeletonBlock height="60px" width="100%" /></div>
              ))
            ) : bestSellingProducts.length === 0 ? (
              <div className="analytics-empty">No products sold in this period.</div>
            ) : (
              bestSellingProducts.map((product, index) => (
                <div key={product.id} className="analytics-product-item">
                  <div className="analytics-product-rank">#{index + 1}</div>
                  <div className="analytics-product-img">
                    {product.image ? (
                      <img src={product.image} alt={product.name} />
                    ) : (
                      <Package size={24} color="var(--dash-text-tertiary)" />
                    )}
                  </div>
                  <div className="analytics-product-info">
                    <h4>{product.name}</h4>
                    <span className="analytics-product-meta">
                      {product.quantity} units · {formatCurrency(product.revenue)}
                    </span>
                  </div>
                  <div className="analytics-product-percent">
                    {product.percent.toFixed(1)}%
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
