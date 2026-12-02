import { useEffect, useState } from "react";
import { useAuth } from "../../lib/AuthContext";
import { Search, X } from "lucide-react";
import { api, errorMessage } from "../../lib/api";
import { SkeletonBlock, SkeletonTableRows } from "../../Components/admin/AdminSkeleton";
import "./Inventory.css";

/*
 * Search matches whole words that START with what was typed, instead of any
 * text found inside a word. So "rings" finds "Gold Rings" but no longer finds
 * "Earrings" (which only contains "rings" at its end).
 *
 * A trailing "s" is ignored, so "rings" also finds "Diamond Ring" and
 * "earring" also finds "Pearl Earrings". Several words must all match.
 */
function matchesSearch(name, queryWords) {
  if (queryWords.length === 0) return true;

  const nameWords = String(name ?? "").toLowerCase().match(/[a-z0-9]+/g) || [];

  return queryWords.every((queryWord) => {
    const base =
      queryWord.length > 3 && queryWord.endsWith("s")
        ? queryWord.slice(0, -1)
        : queryWord;

    return nameWords.some((word) => word.startsWith(base));
  });
}

function Inventory() {
  const { user } = useAuth();
  const isStaff = user?.role?.toLowerCase() === "staff";
  const [products, setProducts] = useState([]);
  const [summary, setSummary] = useState({ totalProducts: 0, totalUnits: 0, outOfStockCount: 0, lowStockCount: 0, threshold: 5 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [searchTerm, setSearchTerm] = useState("");

  // Sorting state
  const [sortConfig, setSortConfig] = useState({
    key: null,
    direction: "asc",
  });

  useEffect(() => {
    let cancelled = false;

    const loadInventory = async () => {
      setLoading(true);
      setError("");
      try {
        const data = await api.get(isStaff ? "/staff/inventory" : "/admin/inventory");
        if (cancelled) return;
        setProducts(data.inventory);
        setSummary(data.summary || {
          totalProducts: data.inventory.length,
          totalUnits: data.inventory.reduce((sum, product) => sum + (product.stock || 0), 0),
          outOfStockCount: data.inventory.filter((product) => product.stock === 0).length,
          lowStockCount: data.inventory.filter((product) => product.stock > 0 && product.stock <= 5).length,
          threshold: 5,
        });
      } catch (err) {
        if (!cancelled) setError(errorMessage(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    loadInventory();
    return () => {
      cancelled = true;
    };
  }, [isStaff]);

  // Update stock by delta, persisting the change to the backend
  const updateStock = async (product, change) => {
    if (isStaff) return;

    const newStock = Math.max(0, product.stock + change);
    if (newStock === product.stock) return;

    try {
      const { product: updated } = await api.patch(`/admin/inventory/${product._id}`, { stock: newStock });
      setProducts((current) => {
        const next = current.map((item) =>
          item._id === product._id
            ? { ...item, stock: updated.stock, available: updated.available, isOutOfStock: updated.stock === 0, isLowStock: updated.stock > 0 && updated.stock <= summary.threshold }
            : item
        );
        
        // Recalculate summary metrics
        setSummary((prevSummary) => ({
          ...prevSummary,
          totalUnits: next.reduce((sum, item) => sum + (item.stock || 0), 0),
          outOfStockCount: next.filter((item) => item.stock === 0).length,
          lowStockCount: next.filter((item) => item.stock > 0 && item.stock <= prevSummary.threshold).length,
        }));
        
        return next;
      });
    } catch (err) {
      window.alert(errorMessage(err));
    }
  };

  const { totalProducts, totalUnits, outOfStockCount, lowStockCount, threshold } = summary;

  // Get stock status
  const getStockStatus = (product) => {
    const stock = product.stock;

    if (stock == null || isNaN(stock) || stock < 0) {
      return "Invalid";
    }

    if (stock === 0) {
      return "Out of Stock";
    }

    if (stock <= threshold) {
      return "Low Stock";
    }

    return "In Stock";
  };


  // Handle column sorting
  const handleSort = (key) => {

    setSortConfig((current) => ({
      key,
      direction:
        current.key === key && current.direction === "asc"
          ? "desc"
          : "asc",
    }));

  };


  // Sort products
  const queryWords = searchTerm.toLowerCase().match(/[a-z0-9]+/g) || [];
  const sortedProducts = products
    .filter((product) => matchesSearch(product.name, queryWords))
    .sort((a, b) => {

    if (!sortConfig.key) {
      return 0;
    }

    let valueA = sortConfig.key === "category" ? a.category?.name : a[sortConfig.key];
    let valueB = sortConfig.key === "category" ? b.category?.name : b[sortConfig.key];

    if (typeof valueA === "string") {
      valueA = valueA.toLowerCase();
      valueB = valueB.toLowerCase();
    }

    if (valueA < valueB) {
      return sortConfig.direction === "asc" ? -1 : 1;
    }

    if (valueA > valueB) {
      return sortConfig.direction === "asc" ? 1 : -1;
    }

    return 0;
  });


  // Sort arrow
  const getSortArrow = (key) => {

    if (sortConfig.key !== key) {
      return "↕";
    }

    return sortConfig.direction === "asc"
      ? "↑"
      : "↓";
  };


  return (
    <div className="inventory-page">

      {/* Header */}

      <div className="inventory-header">

        <div>
          <h1>Inventory</h1>

          <p>
            {isStaff ? "View product stock levels" : "Monitor and manage product stock"}
          </p>
        </div>

      </div>

      {error && <p className="admin-error-banner" role="alert">{error}</p>}


      {/* Summary Cards */}

      <div className="inventory-stats">

        {[
          ["Total Products", totalProducts, ""],
          ["Total Stock", totalUnits, ""],
          [`Low Stock (≤${threshold})`, lowStockCount, "low"],
          ["Out of Stock", outOfStockCount, "out"],
        ].map(([label, value, variant]) => (
          <div className={`inventory-card ${variant}`} key={label}>
            {loading ? (
              <>
                <SkeletonBlock style={{ width: "60%", height: 11, marginBottom: 12 }} />
                <SkeletonBlock style={{ width: "35%", height: 25 }} />
              </>
            ) : (
              <>
                <span>{label}</span>
                <strong>{value}</strong>
              </>
            )}
          </div>
        ))}

      </div>


      {/* Inventory Table */}

      <div className="inventory-table-container">

        <div className="table-header">

          <div className="inventory-table-heading">
            <div>
            <h2>Stock List</h2>

            <p>
              {isStaff ? "Current stock levels" : "Manage the current stock of your products"}
            </p>
            </div>
            <div className="inventory-search">
              <Search size={16} aria-hidden="true" />
              <input
                type="search"
                aria-label="Search inventory by product name"
                placeholder="Search product name"
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
              />
              {searchTerm && (
                <button
                  type="button"
                  className="inventory-search-clear"
                  aria-label="Clear product search"
                  onClick={() => setSearchTerm("")}
                >
                  <X size={15} />
                </button>
              )}
            </div>
          </div>

        </div>


        <div className="inventory-table-scroll">
        <table>

          <thead>

            <tr>

              <th onClick={() => handleSort("name")}>
                Product {getSortArrow("name")}
              </th>

              <th onClick={() => handleSort("category")}>
                Category {getSortArrow("category")}
              </th>

              <th onClick={() => handleSort("stock")}>
                Current Stock {getSortArrow("stock")}
              </th>

              <th>
                Status
              </th>

              {!isStaff && <th>Update Stock</th>}

            </tr>

          </thead>


          <tbody aria-busy={loading}>

            {loading && <SkeletonTableRows columns={isStaff ? 4 : 5} rows={6} />}

            {!loading && products.length === 0 && (
              <tr>
                <td colSpan={isStaff ? "4" : "5"} style={{ textAlign: "center", padding: "30px 13px", color: "#999" }}>
                  No products yet.
                </td>
              </tr>
            )}

            {!loading && products.length > 0 && sortedProducts.length === 0 && (
              <tr>
                <td colSpan={isStaff ? "4" : "5"} style={{ textAlign: "center", padding: "30px 13px", color: "#667085" }}>
                  No products match “{searchTerm}”.
                </td>
              </tr>
            )}

            {!loading && sortedProducts.map((product) => (

              <tr key={product._id}>

                <td>
                  <strong>{product.name}</strong>
                </td>

                <td>
                  {product.category?.name ?? "—"}
                </td>

                <td>
                  <strong>
                    {product.stock}
                  </strong>
                </td>

                <td>

                  <span
                    className={`stock-status ${
                      (product.stock == null || isNaN(product.stock) || product.stock < 0) 
                        ? "invalid"
                        : product.stock === 0
                        ? "out"
                        : product.stock <= threshold
                        ? "low"
                        : "in"
                    }`}
                  >
                    {getStockStatus(product)}
                  </span>

                </td>

                {!isStaff && <td>

                  <div className="stock-controls">

                    <button
                      onClick={() =>
                        updateStock(product, -1)
                      }
                      disabled={product.stock === 0}
                    >
                      −
                    </button>

                    <span>
                      {product.stock}
                    </span>

                    <button
                      onClick={() =>
                        updateStock(product, 1)
                      }
                    >
                      +
                    </button>

                  </div>

                </td>}

              </tr>

            ))}

          </tbody>

        </table>
        </div>

      </div>

    </div>
  );
}

export default Inventory;