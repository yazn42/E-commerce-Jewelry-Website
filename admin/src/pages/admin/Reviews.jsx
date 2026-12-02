import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Search, Trash2, X } from "lucide-react";
import { api, errorMessage, productImageUrl } from "../../lib/api";
import { SkeletonBlock, SkeletonTableRows } from "../../Components/admin/AdminSkeleton";
import { useAuth } from "../../lib/AuthContext";
import AdminFilterDropdown from "../../Components/admin/AdminFilterDropdown";
import "./Reviews.css";

/*
 * Typing "5", "5 star" or "5 stars" in the review search finds reviews
 * with exactly that many stars (instead of searching the review text).
 */
const STAR_QUERY = /^([1-5])(?:\s*-?\s*stars?)?$/;

function matchesReviewFilters(review, statusFilter, ratingFilter) {
  const status = String(review.status || "Pending").toLowerCase();

  if (statusFilter !== "All" && status !== statusFilter.toLowerCase()) {
    return false;
  }

  if (ratingFilter !== "All" && Number(review.rating) !== Number(ratingFilter)) {
    return false;
  }

  return true;
}

function Reviews() {
  const { user } = useAuth();
  const isStaff = user?.role?.toLowerCase() === "staff";
  const [activeTab, setActiveTab] = useState("product");
  const [productReviews, setProductReviews] = useState([]);
  const [products, setProducts] = useState([]);
  const [productSearch, setProductSearch] = useState("");
  const [reviewSearch, setReviewSearch] = useState("");
  const [selectedProductId, setSelectedProductId] = useState("");
  const [appReviews, setAppReviews] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [deletingReview, setDeletingReview] = useState(null);
  const [isDeletingReview, setIsDeletingReview] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [reviewStatusFilter, setReviewStatusFilter] = useState("All");
  const [reviewRatingFilter, setReviewRatingFilter] = useState("All");
  const [appStatusFilter, setAppStatusFilter] = useState("All");
  const [appRatingFilter, setAppRatingFilter] = useState("All");

  const formatDate = (value) =>
    value
      ? new Date(value).toLocaleDateString("en-GB", {
          day: "2-digit",
          month: "short",
          year: "numeric",
        })
      : "—";

  const loadReviews = useCallback(async () => {
    setIsLoading(true);
    setError("");
    try {
      const [productData, appData, productsData] = await Promise.all([
        api.get(isStaff ? "/staff/reviews" : "/admin/reviews"),
        api.get(isStaff ? "/staff/app-reviews" : "/admin/app-reviews"),
        api.get("/products"),
      ]);

      const reviews = productData.reviews || [];
      setProducts(Array.isArray(productsData) ? productsData : productsData.products || []);
      const missingImageProductIds = !isStaff
        ? [...new Set(reviews
            .filter((review) =>
              !productImageUrl(review.productId?.image) &&
              !productImageUrl(review.productId?.images?.[0]) &&
              review.productId?._id
            )
            .map((review) => String(review.productId._id)))]
        : [];
      const productDetails = await Promise.all(
        missingImageProductIds.map((id) =>
          api.get(`/products/${id}`).catch(() => null)
        )
      );
      const catalogImages = new Map(
        productDetails
          .map((product, index) => [
            missingImageProductIds[index],
            productImageUrl(product?.images?.[0]) || productImageUrl(product?.image),
          ])
          .filter(([, image]) => image)
      );

      setProductReviews(
        reviews.map((review) => ({
          ...review,
          customer: review.customerId?.name || review.customerId?.email || "Unknown customer",
          product: review.productId?.name || "Unknown product",
          image: productImageUrl(review.productId?.image) ||
            productImageUrl(review.productId?.images?.[0]) ||
            catalogImages.get(String(review.productId?._id)),
          review: review.comment,
          date: formatDate(review.createdAt),
        }))
      );
      setAppReviews(
        (appData.reviews || []).map((review) => ({
          ...review,
          customer: review.customerId?.name || review.customerId?.email || "Unknown customer",
          review: review.comment,
          date: formatDate(review.createdAt),
        }))
      );
    } catch (err) {
      setError(
        isStaff && err.status === 403
          ? "Your Staff account does not have permission to access the reviews endpoints."
          : errorMessage(err)
      );
    } finally {
      setIsLoading(false);
    }
  }, [isStaff]);

  useEffect(() => {
    const loadTimer = setTimeout(loadReviews, 0);
    return () => clearTimeout(loadTimer);
  }, [loadReviews]);

  const productCollections = useMemo(() => {
    const grouped = productReviews
      .filter((review) => String(review.status || "").toLowerCase() === "approved")
      .reduce((products, review) => {
      const key = review.productId?._id || review.product;
      const current = products[key] || {
        id: key,
        name: review.product,
        image: review.image,
        ratings: [],
      };
      current.ratings.push(Number(review.rating) || 0);
      products[key] = current;
      return products;
      }, {});
    const products = Object.values(grouped).map((product) => ({
      ...product,
      average: product.ratings.length
        ? product.ratings.reduce((sum, rating) => sum + rating, 0) / product.ratings.length
        : 0,
      count: product.ratings.length,
    }));

    return {
      topRated: [...products].sort(
        (a, b) => b.average - a.average || b.count - a.count
      ),
      mostReviewed: [...products].sort(
        (a, b) => b.count - a.count || b.average - a.average
      ),
    };
  }, [productReviews]);

  const productHighlights = useMemo(() => ({
    topRated: productCollections.topRated[0],
    mostReviewed: productCollections.mostReviewed[0],
  }), [productCollections]);

  const productsWithReviews = useMemo(() => {
    const reviewsByProduct = new Map();
    productReviews.forEach((review) => {
      const productId = String(review.productId?._id || review.productId || "");
      if (!productId) return;
      const reviewsForProduct = reviewsByProduct.get(productId) || [];
      reviewsForProduct.push(review);
      reviewsByProduct.set(productId, reviewsForProduct);
    });

    return products.map((product) => ({
      ...product,
      reviews: reviewsByProduct.get(String(product._id)) || [],
    }));
  }, [products, productReviews]);

  const filteredProducts = useMemo(() => {
    const query = productSearch.trim().toLowerCase();
    return productsWithReviews.filter((product) =>
      String(product.name || "").toLowerCase().includes(query)
    );
  }, [productsWithReviews, productSearch]);

  const filteredProductReviews = useMemo(() => {
    const query = reviewSearch.trim().toLowerCase();
    const starMatch = query.match(STAR_QUERY);

    return productReviews.filter((review) => {
      if (!matchesReviewFilters(review, reviewStatusFilter, reviewRatingFilter)) {
        return false;
      }

      if (!query) return true;

      if (starMatch) {
        return Number(review.rating) === Number(starMatch[1]);
      }

      return [review.customer, review.product, review.review, review.status]
        .some((value) => String(value || "").toLowerCase().includes(query));
    });
  }, [productReviews, reviewSearch, reviewStatusFilter, reviewRatingFilter]);

  const filteredAppReviews = useMemo(
    () =>
      appReviews.filter((review) =>
        matchesReviewFilters(review, appStatusFilter, appRatingFilter)
      ),
    [appReviews, appStatusFilter, appRatingFilter]
  );

  const selectedProduct = productsWithReviews.find(
    (product) => String(product._id) === selectedProductId
  );

  const confirmDeleteReview = async () => {
    if (!deletingReview || isDeletingReview) return;

    setIsDeletingReview(true);
    setDeleteError("");
    try {
      const endpoint = deletingReview.type === "product"
        ? `/admin/reviews/${deletingReview.id}`
        : `/admin/app-reviews/${deletingReview.id}`;
      await api.delete(endpoint);
      if (deletingReview.type === "product") {
        setProductReviews((reviews) =>
          reviews.filter((review) => review._id !== deletingReview.id)
        );
      } else {
        setAppReviews((reviews) =>
          reviews.filter((review) => review._id !== deletingReview.id)
        );
      }
      setDeletingReview(null);
    } catch (err) {
      setDeleteError(errorMessage(err));
    } finally {
      setIsDeletingReview(false);
    }
  };

  const updateProductReviewStatus = async (review, status) => {
    try {
      const data = await api.patch(`/admin/reviews/${review._id}/status`, { status });
      const normalizedStatus = String(data?.review?.status || status || "Pending");
      setProductReviews((reviews) =>
        reviews.map((item) =>
          item._id === review._id
            ? {
                ...item,
                ...data.review,
                status: normalizedStatus,
                customer: item.customer,
                product: item.product,
                image: item.image,
                review: item.review,
                date: item.date,
              }
            : item
        )
      );
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const updateAppReviewStatus = async (review, status) => {
    try {
      const data = await api.patch(`/admin/app-reviews/${review._id}/status`, { status });
      const normalizedStatus = String(data?.review?.status || status || "Pending");
      setAppReviews((reviews) =>
        reviews.map((item) =>
          item._id === review._id
            ? {
                ...item,
                ...data?.review,
                status: normalizedStatus,
                customer: item.customer,
                review: item.review,
                date: item.date,
              }
            : item
        )
      );
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  // Status + star-rating dropdowns used by the product and app review lists
  const renderReviewFilters = (status, onStatus, rating, onRating, label) => (
    <>
      <AdminFilterDropdown
        className="review-filter"
        aria-label={`Filter ${label} by status`}
        value={status}
        onChange={onStatus}
        options={[
          { value: "All", label: "All status" },
          { value: "Pending", label: "Pending" },
          { value: "Approved", label: "Approved" },
          { value: "Rejected", label: "Rejected" },
        ]}
      />

      <AdminFilterDropdown
        className="review-filter"
        aria-label={`Filter ${label} by number of stars`}
        value={rating}
        onChange={onRating}
        options={[
          { value: "All", label: "All ratings" },
          ...[5, 4, 3, 2, 1].map((stars) => ({
            value: String(stars),
            label: `${stars} ${stars === 1 ? "star" : "stars"}`,
          })),
        ]}
      />
    </>
  );

  // Display stars
  const renderStars = (rating) => {
    const safeRating = Math.max(0, Math.min(5, Number(rating) || 0));
    return "★".repeat(safeRating) + "☆".repeat(5 - safeRating);
  };

  return (
    <div className="reviews-page">

      {/* Header */}
      <div className="reviews-header">
        <div>
          <h1>Reviews</h1>
          <p>
            Manage product and app reviews
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="review-tabs">
        <button
          className={
            activeTab === "product"
              ? "review-tab active"
              : "review-tab"
          }
          onClick={() => setActiveTab("product")}
        >
          Product Reviews
        </button>

        <button
          className={
            activeTab === "products"
              ? "review-tab active"
              : "review-tab"
          }
          onClick={() => setActiveTab("products")}
        >
          All Products
        </button>

        <button
          className={
            activeTab === "app"
              ? "review-tab active"
              : "review-tab"
          }
          onClick={() => setActiveTab("app")}
        >
          App Reviews
        </button>
      </div>

      {error && <div className="reviews-error" role="alert">{error}</div>}
      {isLoading && activeTab === "products" && (
        <div className="reviews-loading" role="status">Loading products and reviews...</div>
      )}
      {isLoading && activeTab === "product" && (
        <>
          <div className="review-highlights" aria-hidden="true">
            {Array.from({ length: 2 }, (_, index) => (
              <div className="review-highlight-card" key={index}>
                <SkeletonBlock style={{ width: 94, height: 94, borderRadius: 10 }} />
                <div className="highlight-content" style={{ flex: 1 }}>
                  <SkeletonBlock style={{ width: "48%", marginBottom: 12 }} />
                  <SkeletonBlock style={{ width: "70%", height: 19, marginBottom: 12 }} />
                  <SkeletonBlock style={{ width: "55%", marginBottom: 10 }} />
                  <SkeletonBlock style={{ width: "32%" }} />
                </div>
              </div>
            ))}
          </div>
          <div className="reviews-container">
            <div className="reviews-title">
              <SkeletonBlock style={{ width: 190, height: 20, marginBottom: 10 }} />
              <SkeletonBlock style={{ width: 275 }} />
            </div>
            <table className={isStaff ? "product-review-table staff-review-table" : "product-review-table"}>
              <thead><tr>{["Customer", "Product", "Rating", "Review", "Status", "Date", ...(!isStaff ? ["Action"] : [])].map((heading) => <th key={heading}>{heading}</th>)}</tr></thead>
              <tbody aria-busy="true"><SkeletonTableRows columns={isStaff ? 6 : 7} rows={5} /></tbody>
            </table>
          </div>
        </>
      )}
      {isLoading && activeTab === "app" && (
        <div className="reviews-container">
          <div className="reviews-title">
            <SkeletonBlock style={{ width: 150, height: 20, marginBottom: 10 }} />
            <SkeletonBlock style={{ width: 310 }} />
          </div>
          <table className={isStaff ? "app-review-table staff-review-table" : "app-review-table"}>
            <thead><tr>{["Customer", "Rating", "Review", "Date", ...(!isStaff ? ["Action"] : [])].map((heading) => <th key={heading}>{heading}</th>)}</tr></thead>
            <tbody aria-busy="true"><SkeletonTableRows columns={isStaff ? 4 : 5} rows={5} /></tbody>
          </table>
        </div>
      )}

      {/* Products and their reviews */}
      {!isLoading && activeTab === "products" && (
        <>
          <section className="reviews-container all-products-container" aria-labelledby="all-products-title">
            <div className="reviews-title all-products-header">
              <div>
                <h2 id="all-products-title">All Products</h2>
                <p>Search products and select one to view its reviews.</p>
              </div>
              <label className="review-product-search">
                <Search size={17} aria-hidden="true" />
                <input
                  type="search"
                  aria-label="Search products"
                  placeholder="Search products"
                  value={productSearch}
                  onChange={(event) => setProductSearch(event.target.value)}
                />
              </label>
            </div>

            {filteredProducts.length === 0 ? (
              <p className="review-products-empty">
                {products.length ? "No products match your search." : "No products found."}
              </p>
            ) : (
              <div className="review-product-grid">
                {filteredProducts.map((product) => {
                  const image = productImageUrl(product.images?.[0]) || productImageUrl(product.image);
                  const isSelected = String(product._id) === selectedProductId;
                  return (
                    <button
                      type="button"
                      className={`review-product-card${isSelected ? " is-selected" : ""}`}
                      key={product._id}
                      aria-pressed={isSelected}
                      onClick={() => setSelectedProductId(String(product._id))}
                    >
                      {image ? (
                        <img src={image} alt="" className="review-product-card-image" />
                      ) : (
                        <span className="review-product-card-image review-product-card-placeholder" aria-hidden="true">💎</span>
                      )}
                      <span className="review-product-card-details">
                        <strong>{product.name || "Unnamed product"}</strong>
                        <span>{product.reviews.length} {product.reviews.length === 1 ? "review" : "reviews"}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {selectedProduct && (
            <section className="reviews-container selected-product-reviews" aria-labelledby="selected-product-title">
              <div className="reviews-title">
                <h2 id="selected-product-title">{selectedProduct.name || "Product"} Reviews</h2>
                <p>{selectedProduct.reviews.length} {selectedProduct.reviews.length === 1 ? "review" : "reviews"} for this product</p>
              </div>
              {selectedProduct.reviews.length === 0 ? (
                <p className="review-products-empty">No reviews have been submitted for this product yet.</p>
              ) : (
                <div className="selected-product-review-list">
                  {selectedProduct.reviews.map((review) => (
                    <article className="selected-product-review" key={review._id}>
                      <div className="selected-product-review-heading">
                        <strong>{review.customer}</strong>
                        <span className="stars" aria-label={`${review.rating} out of 5 stars`}>
                          {renderStars(review.rating)}
                        </span>
                        <span className={`review-status-badge ${String(review.status || "Pending").toLowerCase()}`}>
                          {review.status || "Pending"}
                        </span>
                        <time>{review.date}</time>
                      </div>
                      <p>{review.review || "No written comment."}</p>
                    </article>
                  ))}
                </div>
              )}
            </section>
          )}
        </>
      )}

      {/* Product Reviews */}
      {!isLoading && activeTab === "product" && (
        <>
          <div className="review-highlights">
            <div className="review-highlight-card">
              <div className="highlight-image">
                {productHighlights.topRated?.image ? (
                  <img
                    src={productHighlights.topRated.image}
                    alt={productHighlights.topRated.name || "Top rated product"}
                  />
                ) : (
                  <span className="highlight-placeholder">💎</span>
                )}
              </div>
              <div className="highlight-content">
                <span className="highlight-label">TOP RATED PRODUCT</span>
                <h3>{productHighlights.topRated?.name || "No product reviews yet"}</h3>
                <div className="highlight-rating">
                  <span>{renderStars(productHighlights.topRated?.average || 0)}</span>
                  <strong>{productHighlights.topRated?.average?.toFixed(1) || "0.0"}</strong>
                </div>
                <p>{productHighlights.topRated?.count || 0} Reviews</p>
              </div>
            </div>

            <div className="review-highlight-card">
              <div className="highlight-image">
                {productHighlights.mostReviewed?.image ? (
                  <img
                    src={productHighlights.mostReviewed.image}
                    alt={productHighlights.mostReviewed.name || "Most reviewed product"}
                  />
                ) : (
                  <span className="highlight-placeholder">💎</span>
                )}
              </div>
              <div className="highlight-content">
                <span className="highlight-label">MOST REVIEWED PRODUCT</span>
                <h3>{productHighlights.mostReviewed?.name || "No product reviews yet"}</h3>
                <div className="highlight-rating">
                  <span>{renderStars(productHighlights.mostReviewed?.average || 0)}</span>
                  <strong>{productHighlights.mostReviewed?.average?.toFixed(1) || "0.0"}</strong>
                </div>
                <p>{productHighlights.mostReviewed?.count || 0} Reviews</p>
              </div>
            </div>
          </div>

          {/* Product Review List */}
          <div className="reviews-container">

            <div className="reviews-title all-products-header">
              <div>
                <h2>All Product Reviews</h2>
                <p>Reviews submitted for individual products</p>
              </div>
              <div className="review-toolbar">
                <label className="review-product-search">
                  <Search size={17} aria-hidden="true" />
                  <input
                    type="search"
                    aria-label="Search product reviews"
                    placeholder="Search reviews"
                    value={reviewSearch}
                    onChange={(event) => setReviewSearch(event.target.value)}
                  />
                </label>

                {renderReviewFilters(
                  reviewStatusFilter,
                  setReviewStatusFilter,
                  reviewRatingFilter,
                  setReviewRatingFilter,
                  "product reviews"
                )}
              </div>
            </div>

            <table className={isStaff ? "product-review-table staff-review-table" : "product-review-table"}>
              <thead>
                <tr>
                  <th>Customer</th>
                  <th>Product</th>
                  <th>Rating</th>
                  <th>Review</th>
                  <th>Status</th>
                  <th>Date</th>
                  {!isStaff && <th>Action</th>}
                </tr>
              </thead>

              <tbody>

                {filteredProductReviews.length === 0 && !error && (
                  <tr>
                    <td colSpan={isStaff ? "6" : "7"} className="reviews-empty">
                      {productReviews.length ? "No reviews match your search or filters." : "No product reviews found."}
                    </td>
                  </tr>
                )}
                {filteredProductReviews.map((review) => {
                  const statusValue = String(review.status || "Pending");
                  const normalizedStatus = statusValue.toLowerCase();
                  const isApproved = normalizedStatus === "approved";
                  const isRejected = normalizedStatus === "rejected";

                  return (
                    <tr key={review._id}>
                      <td>
                        <strong>{review.customer}</strong>
                      </td>

                      <td>
                        <div className="review-product">
                          {review.image ? (
                            <img
                              src={review.image}
                              alt={review.product}
                              className="review-product-image"
                            />
                          ) : (
                            <div className="review-product-image review-image-placeholder">
                              💎
                            </div>
                          )}

                          <div className="review-product-info">
                            <strong>{review.product}</strong>
                            <span>Product</span>
                          </div>
                        </div>
                      </td>

                      <td className="stars">
                        {renderStars(review.rating)}
                      </td>

                      <td>
                        <span className="review-text">{review.review}</span>
                      </td>

                      <td className="review-status-cell">
                        <div className="review-status-stack">
                          <span className={`review-status-badge ${normalizedStatus}`}>
                            {statusValue}
                          </span>
                        </div>
                      </td>

                      <td>{review.date}</td>

                      {!isStaff && (
                        <td className="review-action-cell">
                          <div className="review-action-buttons" aria-label={`Review actions for ${review.customer}`}>
                            <button
                              type="button"
                              className={`review-action-btn approve${isApproved ? " is-active" : ""}`}
                              onClick={() => updateProductReviewStatus(review, "Approved")}
                              title={isApproved ? "Already approved" : "Approve review"}
                              aria-label={`Approve review from ${review.customer}`}
                              disabled={isApproved}
                            >
                              <Check size={14} strokeWidth={2.6} />
                            </button>
                            <button
                              type="button"
                              className={`review-action-btn reject${isRejected ? " is-active" : ""}`}
                              onClick={() => updateProductReviewStatus(review, "Rejected")}
                              title={isRejected ? "Already rejected" : "Reject review"}
                              aria-label={`Reject review from ${review.customer}`}
                              disabled={isRejected}
                            >
                              <X size={14} strokeWidth={2.6} />
                            </button>
                            <button
                              type="button"
                              className="review-action-btn delete"
                              onClick={() => {
                                setDeleteError("");
                                setDeletingReview({
                                  id: review._id,
                                  type: "product",
                                  customer: review.customer,
                                  product: review.product,
                                });
                              }}
                              title="Delete review"
                              aria-label={`Delete review from ${review.customer}`}
                            >
                              <Trash2 size={14} strokeWidth={2.2} />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}

              </tbody>
            </table>

          </div>
        </>
      )}

      {/* App Reviews */}
      {!isLoading && activeTab === "app" && (
        <div className="reviews-container">

          <div className="reviews-title all-products-header">
            <div>
              <h2>App Reviews</h2>

              <p>
                Reviews and feedback about the overall application
              </p>
            </div>

            <div className="review-toolbar">
              {renderReviewFilters(
                appStatusFilter,
                setAppStatusFilter,
                appRatingFilter,
                setAppRatingFilter,
                "app reviews"
              )}
            </div>
          </div>

          <table className={isStaff ? "app-review-table staff-review-table" : "app-review-table"}>
            <thead>
              <tr>
                <th>Customer</th>
                <th>Rating</th>
                <th>Review</th>
                <th>Status</th>
                <th>Date</th>
                {!isStaff && <th>Action</th>}
              </tr>
            </thead>

            <tbody>

              {filteredAppReviews.length === 0 && !error && (
                <tr>
                  <td colSpan={isStaff ? "5" : "6"} className="reviews-empty">
                    {appReviews.length ? "No reviews match your filters." : "No app reviews found."}
                  </td>
                </tr>
              )}
              {filteredAppReviews.map((review) => {
                const statusValue = String(review.status || "Pending");
                const normalizedStatus = statusValue.toLowerCase();
                const isApproved = normalizedStatus === "approved";
                const isRejected = normalizedStatus === "rejected";

                return (
                <tr key={review._id}>
                  <td>
                    <strong>{review.customer}</strong>
                  </td>

                  <td className="stars">
                    {renderStars(review.rating)}
                  </td>

                  <td>
                    <span className="review-text">{review.review}</span>
                  </td>

                  <td className="review-status-cell">
                    <div className="review-status-stack">
                      <span className={`review-status-badge ${normalizedStatus}`}>
                        {statusValue}
                      </span>
                    </div>
                  </td>

                  <td>{review.date}</td>

                  {!isStaff && (
                    <td className="review-action-cell">
                      <div className="review-action-buttons" aria-label={`Review actions for ${review.customer}`}>
                        <button
                          type="button"
                          className={`review-action-btn approve${isApproved ? " is-active" : ""}`}
                          onClick={() => updateAppReviewStatus(review, "Approved")}
                          title={isApproved ? "Already approved" : "Approve review"}
                          aria-label={`Approve app review from ${review.customer}`}
                          disabled={isApproved}
                        >
                          <Check size={14} strokeWidth={2.6} />
                        </button>
                        <button
                          type="button"
                          className={`review-action-btn reject${isRejected ? " is-active" : ""}`}
                          onClick={() => updateAppReviewStatus(review, "Rejected")}
                          title={isRejected ? "Already rejected" : "Reject review"}
                          aria-label={`Reject app review from ${review.customer}`}
                          disabled={isRejected}
                        >
                          <X size={14} strokeWidth={2.6} />
                        </button>
                        <button
                          type="button"
                          className="review-action-btn delete"
                          onClick={() => {
                            setDeleteError("");
                            setDeletingReview({
                              id: review._id,
                              type: "app",
                              customer: review.customer,
                            });
                          }}
                          title="Delete review"
                          aria-label={`Delete app review from ${review.customer}`}
                        >
                          <Trash2 size={14} strokeWidth={2.2} />
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
                );
              })}

            </tbody>
          </table>

        </div>
      )}

      {deletingReview && (
        <div
          className="review-delete-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !isDeletingReview) {
              setDeletingReview(null);
              setDeleteError("");
            }
          }}
        >
          <section
            className="review-delete-modal"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="review-delete-title"
            aria-describedby="review-delete-description"
          >
            <div className="review-delete-icon">
              <Trash2 size={20} aria-hidden="true" />
            </div>
            <h2 id="review-delete-title">Delete this review?</h2>
            <p id="review-delete-description">
              This will permanently remove the {deletingReview.type === "product" ? "product" : "app"} review
              from {deletingReview.customer}.
              {deletingReview.product && ` Product: ${deletingReview.product}.`}
            </p>
            {deleteError && <p className="review-delete-error" role="alert">{deleteError}</p>}
            <div className="review-delete-actions">
              <button
                type="button"
                onClick={() => {
                  setDeletingReview(null);
                  setDeleteError("");
                }}
                disabled={isDeletingReview}
              >
                Cancel
              </button>
              <button
                type="button"
                className="confirm"
                onClick={confirmDeleteReview}
                disabled={isDeletingReview}
              >
                {isDeletingReview ? "Deleting..." : "Delete review"}
              </button>
            </div>
          </section>
        </div>
      )}

    </div>
  );
}

export default Reviews;
