import { useEffect, useMemo, useState } from "react";
import { Search, X, Printer, Eye } from "lucide-react";
import { api, errorMessage } from "../../lib/api";
import { SkeletonBlock } from "../../Components/admin/AdminSkeleton";
import { useAuth } from "../../lib/AuthContext";
import AdminFilterDropdown from "../../Components/admin/AdminFilterDropdown";
import "./Orders.css";

const STATUS_OPTIONS = [
  "Order Placed",
  "Confirmed",
  "Processing",
  "Shipped",
  "Delivered",
  "Cancelled",
];

const DELIVERY_STATUSES = [
  "Order Placed",
  "Confirmed",
  "Processing",
  "Shipped",
  "Delivered",
];

const getStatusClass = (status = "") =>
  status.toLowerCase().replace(/\s+/g, "-");

const formatOrderDate = (value) =>
  value
    ? new Date(value).toLocaleDateString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      })
    : null;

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

const mapOrder = (order) => {
  const products = (order.items || []).map((item) => ({
    name: item.productName || "Product",
    qty: Number(item.quantity) || 0,
    price: Number(item.price) || 0,
  }));
  const itemTotal = products.reduce(
    (sum, item) => sum + item.price * item.qty,
    0
  );

  const couponDiscount = Number(order.couponDiscount) || 0;
  const referralDiscount = Number(order.referralDiscount) || 0;
  const totalDiscount = couponDiscount + referralDiscount;

  const finalAmountValue = order.totalAmount ?? order.finalAmount ?? (itemTotal - totalDiscount);
  const finalAmount = Number.isFinite(Number(finalAmountValue)) ? Number(finalAmountValue) : itemTotal;

  // Accurately resolve original order amount before discount
  let originalAmount = Number(order.originalAmount);
  if (!Number.isFinite(originalAmount) || originalAmount <= 0 || (totalDiscount > 0 && originalAmount <= finalAmount)) {
    originalAmount = itemTotal > 0 ? itemTotal : finalAmount + totalDiscount;
  }

  // Normalize any legacy/unexpected "Packing" status to "Processing"
  const rawStatus = order.orderStatus || order.status || "Order Placed";
  const status = rawStatus === "Packing" ? "Processing" : rawStatus;

  return {
    id: order._id,
    displayId: `#${String(order._id).slice(-6)}`,
    customer: order.userId?.name || "Unknown customer",
    email: order.userId?.email || "",
    products,
    originalAmount,
    couponCode: order.couponCode || null,
    couponDiscount,
    referralDiscount,
    discount: totalDiscount,
    finalAmount,
    createdAtTimestamp: order.createdAt ? new Date(order.createdAt).getTime() : 0,
    date: formatOrderDate(order.createdAt) || "—",
    deliveredDate: formatOrderDate(order.deliveredAt),
    address:
      typeof order.shippingAddress === "string"
        ? order.shippingAddress
        : Object.values(order.shippingAddress || {})
            .filter(Boolean)
            .join(", "),
    status,
    totalItems: order.totalItems ?? products.reduce((sum, item) => sum + item.qty, 0),
  };
};

function Orders() {
  const { user } = useAuth();
  const isStaff = user?.role?.toLowerCase() === "staff";
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [modalError, setModalError] = useState("");
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [selectedOrder, setSelectedOrder] = useState(null);

  useEffect(() => {
    let cancelled = false;
    const loadOrders = async () => {
      setLoading(true);
      setError("");
      try {
        if (isStaff) {
          const { orders: responseOrders = [] } = await api.get("/staff/orders/all");
          if (!cancelled) setOrders(responseOrders.map(mapOrder));
        } else {
          const responseOrders = await getAllAdminOrders();
          if (!cancelled) setOrders(responseOrders.map(mapOrder));
        }
      } catch (err) {
        if (!cancelled) setError(errorMessage(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    loadOrders();
    return () => {
      cancelled = true;
    };
  }, [isStaff]);

  const openOrder = async (order) => {
    setSelectedOrder(order);
    setModalError("");

    if (isStaff) return;

    try {
      const { order: details } = await api.get(`/admin/orders/${order.id}`);
      const mappedOrder = mapOrder(details);
      setSelectedOrder(mappedOrder);
    } catch (err) {
      setModalError(errorMessage(err));
    }
  };

  const handleStatusChange = async (orderStatus) => {
    if (!selectedOrder || orderStatus === selectedOrder.status) {
      return;
    }

    setIsUpdatingStatus(true);
    setModalError("");
    try {
      const response = isStaff
        ? orderStatus === "Shipped"
          ? await api.patch(`/staff/orders/${selectedOrder.id}/dispatch`, {})
          : await api.patch(`/staff/orders/${selectedOrder.id}/deliver`, {})
        : await api.put(`/admin/orders/${selectedOrder.id}/status`, {
            orderStatus,
          });
      const order = response.order;

      const mapped = isStaff
        ? {
            ...selectedOrder,
            status: order.orderStatus,
            deliveredDate:
              formatOrderDate(order.deliveredAt) || selectedOrder.deliveredDate,
          }
        : mapOrder(order);

      setOrders((current) =>
        current.map((item) =>
          item.id === mapped.id ? mapped : item
        )
      );

      setSelectedOrder(mapped);
    } catch (err) {
      setModalError(errorMessage(err));
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const filteredOrders = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();

    return orders.filter((order) => {
      const matchesQuery =
        query === "" ||
        order.id.toLowerCase().includes(query) ||
        order.customer.toLowerCase().includes(query);

      const matchesStatus =
        statusFilter === "All" ||
        order.status === statusFilter;

      return matchesQuery && matchesStatus;
    }).sort((a, b) => b.createdAtTimestamp - a.createdAtTimestamp);
  }, [orders, searchTerm, statusFilter]);

  const getProductSummary = (products, totalItems) => {
    if (!products || products.length === 0) {
      return totalItems ? `${totalItems} item(s)` : "No products";
    }

    if (products.length === 1) {
      return `${products[0].name} × ${products[0].qty}`;
    }

    return `${products[0].name} + ${
      products.length - 1
    } more`;
  };

  const handlePrint = () => {
    window.print();
  };

  const currentStatusIndex = selectedOrder
    ? DELIVERY_STATUSES.indexOf(selectedOrder.status)
    : -1;

  return (
    <div className="orders-page">

      {/* =========================
          HEADER
      ========================= */}

      <div className="orders-header">
        <div>
          <h1>Orders</h1>
          <p>{isStaff ? "View orders and complete fulfilment tasks" : "Track customer orders and transactions"}</p>
        </div>
      </div>


      {/* =========================
          SEARCH AND FILTER
      ========================= */}

      <div className="orders-toolbar">

        <div className="search-field">
          <Search size={15} strokeWidth={1.75} />

          <input
            type="text"
            placeholder="Search order ID or customer"
            value={searchTerm}
            onChange={(event) =>
              setSearchTerm(event.target.value)
            }
          />
        </div>

        <AdminFilterDropdown
          className="status-filter"
          value={statusFilter}
          onChange={setStatusFilter}
          options={[
            { value: "All", label: "All statuses" },
            ...STATUS_OPTIONS.map((status) => ({ value: status, label: status })),
          ]}
        />

        <span className="results-count">
          {filteredOrders.length} of {orders.length} orders
        </span>

      </div>


      {/* =========================
          ORDERS LIST
      ========================= */}

      <div className="orders-list">

        <div className="orders-list-header">
          <span>Order</span>
          <span>Customer</span>
          <span>Products</span>
          <span>{isStaff ? "Amount" : "Transaction"}</span>
          <span>Date</span>
          <span>Status</span>
          <span></span>
        </div>


        {loading ? (
          Array.from({ length: 6 }, (_, index) => (
            <div className="order-row" key={index} aria-hidden="true">
              <div className="order-id"><SkeletonBlock style={{ width: "65%" }} /></div>
              <div className="order-customer"><SkeletonBlock style={{ width: "76%" }} /></div>
              <div className="order-products"><SkeletonBlock style={{ width: "70%" }} /></div>
              <div className="order-transaction"><SkeletonBlock style={{ width: "58%" }} /></div>
              <div className="order-date"><SkeletonBlock style={{ width: "75%" }} /></div>
              <div className="order-status-wrapper"><SkeletonBlock style={{ width: "68%", height: 22 }} /></div>
              <SkeletonBlock style={{ width: "55%", height: 30 }} />
            </div>
          ))
        ) : error ? (
          <div className="empty-state">
            {error}
          </div>
        ) : filteredOrders.length === 0 ? (
          <div className="empty-state">
            No orders match your search.
          </div>
        ) : (
          filteredOrders.map((order) => (
            <div
              className="order-row"
              key={order.id}
              onClick={() => openOrder(order)}
            >

              <div className="order-id">
                {order.displayId}
              </div>

              <div className="order-customer">
                {order.customer}
              </div>

              <div className="order-products">
                {getProductSummary(order.products, order.totalItems)}
              </div>

              <div className="order-transaction">
                {isStaff ? (
                  <strong>₹{order.finalAmount.toLocaleString("en-IN")}</strong>
                ) : (
                  <>
                    <strong>₹{order.finalAmount.toLocaleString("en-IN")}</strong>
                    {order.discount > 0 && (
                      <span>₹{order.originalAmount.toLocaleString("en-IN")}</span>
                    )}
                  </>
                )}
              </div>

              <div className="order-date">
                {order.date}
              </div>

              <div className="order-status-wrapper">
                <span
                  className={`order-status ${getStatusClass(
                    order.status
                  )}`}
                >
                  {order.status}
                </span>
              </div>

              <button
                className="view-details-btn"
                onClick={(event) => {
                  event.stopPropagation();
                  openOrder(order);
                }}
              >
                <Eye size={15} strokeWidth={1.8} />
                View
              </button>

            </div>
          ))
        )}

      </div>


      {/* =========================
          ORDER DETAILS MODAL
      ========================= */}

      {selectedOrder && (
        <div
          className="order-modal-overlay"
          onClick={() => setSelectedOrder(null)}
        >

          <div
            className="order-modal"
            onClick={(event) => event.stopPropagation()}
          >

            {/* Modal Header */}

            <div className="modal-header">

              <div>
                <span className="modal-order-label">
                  ORDER DETAILS
                </span>

                <h2>{selectedOrder.id}</h2>

                <p>{selectedOrder.date}</p>
              </div>

              <button
                className="close-modal"
                onClick={() => setSelectedOrder(null)}
              >
                <X size={19} />
              </button>

            </div>


            {/* =========================
                CUSTOMER
            ========================= */}

            <div className="modal-section">

              <h3>Customer</h3>

              <div className="customer-details">

                <div>
                  <span>Name</span>
                  <strong>
                    {selectedOrder.customer}
                  </strong>
                </div>

                <div>
                  <span>Email</span>
                  <strong>
                    {selectedOrder.email}
                  </strong>
                </div>

                <div>
                  <span>Delivery Address</span>
                  <strong>
                    {selectedOrder.address || "—"}
                  </strong>
                </div>

              </div>

            </div>


            {/* =========================
                PRODUCTS
            ========================= */}

            <div className="modal-section">

              <h3>Products</h3>

              <div className="modal-products">

                {selectedOrder.products.map(
                  (product, index) => (
                    <div
                      className="modal-product"
                      key={`${product.name}-${index}`}
                    >

                      <div>
                        <strong>
                          {product.name}
                        </strong>

                        <span>
                          ₹{product.price.toLocaleString("en-IN")} × {product.qty}
                        </span>
                      </div>

                      <strong>
                        ₹{(product.price * product.qty).toLocaleString("en-IN")}
                      </strong>

                    </div>
                  )
                )}

              </div>

            </div>


            {/* =========================
                TRANSACTION SUMMARY
            ========================= */}

            <div className="modal-section transaction-section">
                <h3>{isStaff ? "Order Total" : "Transaction Summary"}</h3>
                {!isStaff && (
                  <div className="amount-row">
                    <span>Original Order Amount</span>
                    <span>₹{selectedOrder.originalAmount.toLocaleString("en-IN")}</span>
                  </div>
                )}
                {!isStaff && (selectedOrder.couponDiscount > 0 || (selectedOrder.discount > 0 && selectedOrder.couponCode)) && (
                  <div className="amount-row discount-row">
                    <span>Coupon Discount {selectedOrder.couponCode ? `(${selectedOrder.couponCode})` : ""}</span>
                    <span>− ₹{(selectedOrder.couponDiscount || selectedOrder.discount).toLocaleString("en-IN")}</span>
                  </div>
                )}
                {!isStaff && selectedOrder.referralDiscount > 0 && (
                  <div className="amount-row discount-row">
                    <span>Referral Discount</span>
                    <span>− ₹{selectedOrder.referralDiscount.toLocaleString("en-IN")}</span>
                  </div>
                )}
                <div className="total-paid-row">
                  <div>
                    <span>{isStaff ? "Order Amount" : "Final Amount Payable"}</span>
                    <small>{isStaff ? "Final order total" : "Final amount payable by customer"}</small>
                  </div>
                  <strong>₹{selectedOrder.finalAmount.toLocaleString("en-IN")}</strong>
                </div>
              </div>


            {/* =========================
                ORDER STATUS
            ========================= */}

            <div className="modal-section status-section">

              <div className="status-section-header">

                <div>
                  <h3>Order Status</h3>

                  <p>
                    Current status of this order
                  </p>
                </div>

                <span
                  className={`current-status-badge ${getStatusClass(
                    selectedOrder.status
                  )}`}
                >
                  {selectedOrder.status}
                </span>

              </div>


              {/* Normal Delivery Progress */}

              {selectedOrder.status !== "Cancelled" && (
                <div className="status-progress">

                  {DELIVERY_STATUSES.map(
                    (status, index) => {

                      const isCompleted =
                        currentStatusIndex > index;

                      const isCurrent =
                        currentStatusIndex === index;

                      return (
                        <div
                          className="status-progress-item"
                          key={status}
                        >

                          <div
                            className={`status-step ${
                              isCompleted
                                ? "completed"
                                : ""
                            } ${
                              isCurrent
                                ? "current"
                                : ""
                            }`}
                          >

                            <div className="status-dot">

                              {isCompleted
                                ? "✓"
                                : index + 1}

                            </div>

                            <span>
                              {status}
                            </span>

                          </div>


                          {index <
                            DELIVERY_STATUSES.length -
                              1 && (
                            <div
                              className={`status-line ${
                                currentStatusIndex >
                                index
                                  ? "completed"
                                  : ""
                              }`}
                            />
                          )}

                        </div>
                      );
                    }
                  )}

                </div>
              )}


              {/* Cancelled Status */}

              {selectedOrder.status === "Cancelled" && (
                <div className="cancelled-status-box">

                  <span className="cancelled-status-icon">
                    ×
                  </span>

                  <div>
                    <strong>
                      Order Cancelled
                    </strong>

                    <p>
                      This order has been cancelled
                      and is no longer in the delivery
                      process.
                    </p>
                  </div>

                </div>
              )}


              {/* Change Status */}

              {isStaff ? (
                <div className="change-status-area">
                  {selectedOrder.status !== "Cancelled" &&
                    selectedOrder.status !== "Delivered" &&
                    selectedOrder.status !== "Shipped" && (
                      <>
                        <label className="change-status-label">
                          <span>Dispatch order</span>
                          <small>Mark this order as shipped when it leaves the store.</small>
                        </label>
                        <button className="view-details-btn" disabled={isUpdatingStatus} onClick={() => handleStatusChange("Shipped")}>{isUpdatingStatus ? "Updating…" : "Mark as shipped"}</button>
                      </>
                    )}
                  {selectedOrder.status === "Shipped" && (
                    <button className="view-details-btn dispatch-action-btn" disabled={isUpdatingStatus} onClick={() => handleStatusChange("Delivered")}>{isUpdatingStatus ? "Updating…" : "Mark as delivered"}</button>
                  )}
                  {(selectedOrder.status === "Cancelled" || selectedOrder.status === "Delivered") && (
                    <p>This order has no further staff fulfilment action.</p>
                  )}
                </div>
              ) : (
                <div className="change-status-area">
                  <div className="change-status-label">
                    <span>Change Order Status</span>
                    <small>Select a new status to update this order.</small>
                  </div>
                  <select
                    className={`status-change-select ${getStatusClass(selectedOrder.status)}`}
                    value={selectedOrder.status}
                    onChange={(event) => handleStatusChange(event.target.value)}
                    disabled={isUpdatingStatus}
                  >
                    {STATUS_OPTIONS.map((status) => (
                      <option key={status} value={status}>{status}</option>
                    ))}
                  </select>
                </div>
              )}

              {modalError && (
                <p className="orders-error" role="alert">{modalError}</p>
              )}

            </div>


            {/* =========================
                ORDER INFORMATION
            ========================= */}

            <div className="modal-section">

              <h3>Order Information</h3>

              <div className="order-info-grid">

                <div>
                  <span>Order Date</span>

                  <strong>
                    {selectedOrder.date}
                  </strong>
                </div>

                <div>
                  <span>Delivered Date</span>

                  <strong>
                    {selectedOrder.deliveredDate ||
                      "Not delivered"}
                  </strong>
                </div>

                <div>
                  <span>Current Status</span>

                  <strong
                    className={`order-info-status ${getStatusClass(
                      selectedOrder.status
                    )}`}
                  >
                    {selectedOrder.status}
                  </strong>
                </div>

              </div>

            </div>


            {/* =========================
                FOOTER
            ========================= */}

            <div className="modal-footer">

              <button
                className="print-receipt-btn"
                onClick={handlePrint}
              >
                <Printer size={15} />
                Print Receipt
              </button>

            </div>


            {/* =========================
                PRINTABLE RECEIPT
            ========================= */}

            <div className="print-receipt">

              <div className="receipt-header">

                <h1>SHINE</h1>

                <p>
                  Jewelry E-Commerce
                </p>

              </div>


              <div className="receipt-info">

                <p>
                  <strong>Order ID:</strong>{" "}
                  {selectedOrder.id}
                </p>

                <p>
                  <strong>Date:</strong>{" "}
                  {selectedOrder.date}
                </p>

                <p>
                  <strong>Customer:</strong>{" "}
                  {selectedOrder.customer}
                </p>

                <p>
                  <strong>Email:</strong>{" "}
                  {selectedOrder.email}
                </p>

                <p>
                  <strong>Address:</strong>{" "}
                  {selectedOrder.address || "—"}
                </p>

                <p>
                  <strong>Status:</strong>{" "}
                  {selectedOrder.status}
                </p>

              </div>


              <div className="receipt-products">

                <h3>Products</h3>

                {selectedOrder.products.map(
                  (product, index) => (
                    <div
                      className="receipt-product"
                      key={`${product.name}-${index}`}
                    >

                      <span>
                        {product.name} ×{" "}
                        {product.qty}
                      </span>

                      <span>
                        ₹
                        {(
                          product.price *
                          product.qty
                        ).toLocaleString("en-IN")}
                      </span>

                    </div>
                  )
                )}

              </div>


              <div className="receipt-total">

                <div>
                  <span>Original Order Amount</span>

                  <span>
                    ₹
                    {selectedOrder.originalAmount.toLocaleString(
                      "en-IN"
                    )}
                  </span>
                </div>


                {(selectedOrder.couponDiscount > 0 || (selectedOrder.discount > 0 && selectedOrder.couponCode)) && (
                  <div>

                    <span>
                      Coupon Discount
                      {selectedOrder.couponCode ? ` (${selectedOrder.couponCode})` : ""}
                    </span>

                    <span>
                      − ₹
                      {(selectedOrder.couponDiscount || selectedOrder.discount).toLocaleString(
                        "en-IN"
                      )}
                    </span>

                  </div>
                )}

                {selectedOrder.referralDiscount > 0 && (
                  <div>

                    <span>
                      Referral Discount
                    </span>

                    <span>
                      − ₹
                      {selectedOrder.referralDiscount.toLocaleString(
                        "en-IN"
                      )}
                    </span>

                  </div>
                )}


                <div className="receipt-final">

                  <strong>
                    Final Amount Payable
                  </strong>

                  <strong>
                    ₹
                    {selectedOrder.finalAmount.toLocaleString(
                      "en-IN"
                    )}
                  </strong>

                </div>

              </div>


              <p className="receipt-thank-you">
                Thank you for shopping with Shine!
              </p>

            </div>

          </div>

        </div>
      )}

    </div>
  );
}

export default Orders;
