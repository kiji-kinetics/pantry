import React from "react";
import type {
  CommerceBuyerCatalogListingV1,
  CommerceBuyerCatalogV1,
} from "@kiji-kinetics/commerce-client";
import type { Variant } from "@kiji-kinetics/type-utils";
import { OrderMenu, type OrderMenuSection } from "./order-menu.tsx";
import {
  UsualBar,
  nextFreePickupTime,
  orderForLaterStatus,
  shopServesNow,
  usualLines,
} from "./order-ahead.tsx";
import { CartDrawer } from "./shop-parts.tsx";
import {
  PatisserieMenu,
  patisserieProduct,
  patisserieMastheadDetail,
  type PatisserieMenuItem,
} from "./patisserie.tsx";
import type { StorefrontApp } from "./storefront.tsx";
import type {
  CafeBasket,
  CafeConfiguration,
  CafeInterfaceCopy,
  CafeProductConfiguration,
  CafeProductSelection,
  CafeSelection,
  ShippingBasket,
  StorefrontState,
} from "./storefront-types.ts";
import {
  QuantityStepper,
  cafeBasketHasItems,
  cafeBasketItemCount,
  cafeBasketLines,
  cafeBasketModifiers,
  cafeBasketQuantity,
  cafeBasketTotal,
  cafeCategoryItemCount,
  cafeInterfaceCopy,
  cafeItemCopy,
  cafeMenuItemCount,
  cafeProductPreparation,
  cafeSelection,
  initialCafeBasket,
  initialShippingBasket,
  money,
  publishedMenuSections,
  shippingBasketItem,
  shippingBasketSubtotal,
  shippingCountryCopy,
  shippingListingCount,
  shippingListingImage,
  shippingOrderLines,
  shippingOrderSummaryLines,
  shippingSelection,
} from "./storefront-basket.tsx";
import {
  CafeFlavorMenu,
  CafeMenuItem,
  CafeModifierControls,
  EmptyCatalog,
  FeedbackView,
  MobileCheckoutBar,
} from "./storefront-views.tsx";
import { CAFE_FLAVOR_MENU_COPY } from "./cafe-copy.ts";
import { shopHoursNotice, type ShopHoursNotice } from "./shop-hours-status.ts";

export const storefrontCatalogViews = {
  renderCafeCatalog(
    this: StorefrontApp,
    state: Variant<StorefrontState, "catalog">,
    config: CafeConfiguration,
  ): React.ReactNode {
    const selection = cafeSelection(
      state.context.catalog,
      config,
      this.cafeLanguage,
    );
    const basket =
      state.context.basket.kind === "cafe"
        ? state.context.basket
        : initialCafeBasket();
    const hasItems = cafeBasketHasItems(basket);
    const servingNow = shopServesNow(state.context.catalog.menus);
    const openCopy = cafeInterfaceCopy(this.cafeLanguage);
    // A shop that serves later says so in the place of "Open for pickup".
    const copy = servingNow
      ? openCopy
      : { ...openCopy, pickupOpen: orderForLaterStatus(this.cafeLanguage) };
    const shopName = config.showcase
      ? config.name
      : state.context.session.checkoutProfileConfiguration.presentationPolicy
          .merchantDisplayName;
    // Outside the shop's hours the page takes no order for now (Plan 102); a
    // later pickup time that the buyer chose is still an order (Plan 104).
    const hours = shopHoursNotice(
      state.context.catalog.shopHours,
      Date.now(),
      this.cafeLanguage,
    );
    const closedNow = hours?.open === false;
    const closed = closedNow && this.heldPickupAt(state.context) === undefined;
    // A shop's own pages open the cart as a drawer; the Nuki demo has a column.
    const cartDrawer = config.presentation !== "nuki";
    // "My usual": only for an empty order that has no quote yet.
    const usual =
      selection.ok &&
      !hasItems &&
      this.usual !== undefined &&
      state.continuation.kind === "new" &&
      (servingNow || nextFreePickupTime(this.pickupTimes) !== undefined)
        ? usualLines(this.usual, selection.value, this.cafeLanguage)
        : undefined;
    const usualBar =
      usual === undefined ? null : (
        <UsualBar
          lines={usual}
          language={this.cafeLanguage}
          onOrder={this.orderUsual}
          onForget={this.forgetUsual}
        />
      );
    return (
      <div
        className={
          cartDrawer ? "cafe-app-shell patisserie-shell" : "cafe-app-shell"
        }
      >
        {selection.ok ? (
          <>
            {cartDrawer ? usualBar : null}
            {config.presentation === "patisserie" ? (
              this.renderPatisserieMenu(selection.value, basket, shopName, hours)
            ) : config.presentation === "menu" ? (
              this.renderPublishedMenu(
                selection.value,
                basket,
                copy,
                shopName,
                hours,
              )
            ) : (
              <>
                <nav
                  className="cafe-category-rail"
                  aria-label={copy.categoryNavigationLabel}
                >
                  <a aria-current="page" href="#cafe-order-heading">
                    <span aria-hidden="true">⌂</span>
                    {copy.categoryMenu}
                  </a>
                  <a href="#cafe-drinks">
                    <span aria-hidden="true">○</span>
                    {copy.categoryDrinks}
                  </a>
                  <a href="#cafe-bakes">
                    <span aria-hidden="true">◇</span>
                    {copy.categoryBakes}
                  </a>
                  <a
                    className="cafe-cart-shortcut"
                    href="#pickup-summary-heading"
                  >
                    <span aria-hidden="true">□</span>
                    {copy.basketHeading}
                    <b>{cafeBasketItemCount(basket)}</b>
                  </a>
                </nav>
                <section
                  aria-labelledby="cafe-order-heading"
                  className="cafe-menu"
                >
                  <header className="cafe-app-intro">
                    <div>
                      <p className="eyebrow">{copy.welcome(shopName)}</p>
                      <h1 id="cafe-order-heading" tabIndex={-1}>
                        {copy.title}
                      </h1>
                      <p>{copy.introduction}</p>
                    </div>
                    <div className="pickup-note">
                      <span aria-hidden="true">{closedNow ? "○" : "●"}</span>
                      <strong>{hours?.text ?? copy.pickupOpen}</strong>
                      {closedNow ? null : <small>{copy.pickupDetail}</small>}
                    </div>
                  </header>
                  <div className="cafe-menu-heading">
                    <div>
                      <p className="eyebrow">{copy.menuEyebrow}</p>
                      <h2>{copy.menuHeading}</h2>
                    </div>
                    <span>
                      {cafeMenuItemCount(copy, selection.value.products.length)}
                    </span>
                  </div>
                  <section
                    className="cafe-menu-group"
                    id="cafe-drinks"
                    aria-labelledby="cafe-drinks-heading"
                  >
                    <div className="cafe-menu-group-heading">
                      <h3 id="cafe-drinks-heading">{copy.categoryDrinks}</h3>
                      <span>
                        {cafeCategoryItemCount(
                          copy,
                          selection.value.products,
                          "drink",
                        )}
                      </span>
                    </div>
                    <div className="cafe-product-grid">
                      {this.renderCafeProducts(
                        selection.value,
                        basket,
                        copy,
                        "drink",
                      )}
                    </div>
                  </section>
                  <section
                    className="cafe-menu-group"
                    id="cafe-bakes"
                    aria-labelledby="cafe-bakes-heading"
                  >
                    <div className="cafe-menu-group-heading">
                      <h3 id="cafe-bakes-heading">{copy.categoryBakes}</h3>
                      <span>
                        {cafeCategoryItemCount(
                          copy,
                          selection.value.products,
                          "bake",
                        )}
                      </span>
                    </div>
                    <div className="cafe-product-grid">
                      {this.renderCafeProducts(
                        selection.value,
                        basket,
                        copy,
                        "bake",
                      )}
                    </div>
                  </section>
                  <CafeFlavorMenu
                    copy={CAFE_FLAVOR_MENU_COPY[this.cafeLanguage]}
                    showcase={config.showcase}
                  />
                </section>
              </>
            )}
            {this.placeBasket(
              config,
              <aside
                className="cafe-basket"
                aria-labelledby="pickup-summary-heading"
              >
                <div className="cafe-basket-heading">
                  <div>
                    <p className="eyebrow">{copy.orderEyebrow}</p>
                    <h2 id="pickup-summary-heading">
                      {config.presentation === "menu" && hasItems
                        ? cafeMenuItemCount(copy, cafeBasketItemCount(basket))
                        : copy.basketHeading}
                    </h2>
                  </div>
                  <span className="basket-count">
                    {cafeBasketItemCount(basket)}
                  </span>
                </div>
                {hasItems ? (
                  <ul className="basket-summary">
                    {cafeBasketLines(
                      basket,
                      selection.value,
                      this.cafeLanguage,
                      copy,
                      this.decreaseCafeQuantity,
                      this.increaseCafeQuantity,
                    )}
                  </ul>
                ) : (
                  ((cartDrawer ? null : usualBar) ?? (
                    <p className="empty-basket">{copy.emptyBasket}</p>
                  ))
                )}
                {hasItems ? (
                  <div className="basket-total">
                    <span>{copy.estimatedTotal}</span>
                    <strong>
                      {money(cafeBasketTotal(basket, selection.value))}
                    </strong>
                  </div>
                ) : null}
                <button
                  className="primary-button"
                  type="button"
                  disabled={!hasItems || closed}
                  onClick={this.openCheckout}
                >
                  {copy.checkout}
                </button>
                <p className="basket-footnote">
                  {closed ? hours?.text : copy.checkoutDetail}
                </p>
              </aside>,
            )}
            {hasItems && !this.cartOpen ? (
              <MobileCheckoutBar
                count={cafeBasketItemCount(basket)}
                label={
                  config.presentation === "menu"
                    ? copy.viewOrder
                    : copy.basketHeading
                }
                total={money(cafeBasketTotal(basket, selection.value))}
                onOpen={cartDrawer ? this.openCart : undefined}
              />
            ) : null}
          </>
        ) : (
          <EmptyCatalog message={selection.message} />
        )}
        <FeedbackView feedback={state.feedback} />
      </div>
    );
  },

  /** The basket: a column on the Nuki demo, a drawer on a shop's own pages. */
  placeBasket(
    this: StorefrontApp,
    config: CafeConfiguration,
    basket: React.ReactNode,
  ): React.ReactNode {
    if (config.presentation === "nuki") return basket;
    const copy = cafeInterfaceCopy(this.cafeLanguage);
    return (
      <CartDrawer
        open={this.cartOpen}
        label={copy.basketHeading}
        closeLabel={this.cafeLanguage === "ja" ? "閉じる" : "Close"}
        onClose={this.closeCart}
      >
        {basket}
      </CartDrawer>
    );
  },

  renderPatisserieMenu(
    this: StorefrontApp,
    selection: CafeSelection,
    basket: CafeBasket,
    shopName: string,
    hours?: ShopHoursNotice,
  ): React.ReactNode {
    const items: PatisserieMenuItem[] = [];
    for (const product of selection.products) {
      const patisserie = patisserieProduct(product.config.menuEntryId);
      if (patisserie === undefined) continue;
      items.push({
        slug: patisserie.slug,
        price: money(product.entry.price),
        available: product.entry.availability === "available",
        quantity: cafeBasketQuantity(basket, product.config.menuEntryId),
      });
    }
    const copy = cafeInterfaceCopy(this.cafeLanguage);
    const orderStatusHref = this.orderStatusHref();
    return (
      <section
        aria-label={copy.menuHeading}
        className="cafe-menu patisserie-page"
      >
        <header className="patisserie-masthead">
          <h1 id="cafe-order-heading" tabIndex={-1}>
            {shopName}
          </h1>
          <p>{patisserieMastheadDetail(this.cafeLanguage)}</p>
          {hours === undefined ? null : (
            <span
              className="patisserie-hours-pill"
              data-open={hours.open ? "true" : "false"}
            >
              <span className="patisserie-hours-dot" aria-hidden="true" />
              {hours.text}
            </span>
          )}
        </header>
        <PatisserieMenu
          language={this.cafeLanguage}
          items={items}
          shopNav={{
            cartLabel: copy.basketHeading,
            cartCount: cafeBasketItemCount(basket),
            cartOpen: this.cartOpen,
            onOpenCart: this.openCart,
            ...(orderStatusHref === undefined
              ? {}
              : {
                  orderStatus: {
                    href: orderStatusHref,
                    label: copy.orderStatusNav,
                  },
                }),
          }}
          onIncrease={this.increaseCafeQuantity}
          onDecrease={this.decreaseCafeQuantity}
        />
      </section>
    );
  },

  /**
   * A shop's QR order page: its name, then each section of its published
   * menu with the section's items. No demo copy shows.
   */
  renderPublishedMenu(
    this: StorefrontApp,
    selection: CafeSelection,
    basket: CafeBasket,
    copy: CafeInterfaceCopy,
    shopName: string,
    hours: ShopHoursNotice | undefined,
  ): React.ReactNode {
    const sections = publishedMenuSections(selection, copy.categoryMenu).map(
      (section): OrderMenuSection => ({
        anchor: section.anchor,
        name: section.name,
        countLabel: cafeMenuItemCount(copy, section.products.length),
        items: section.products.map((product) => {
          const { title, description } = cafeItemCopy(
            this.cafeLanguage,
            product.config,
          );
          return {
            id: product.config.menuEntryId,
            title,
            description,
            imageUrl: product.config.imageUrl,
            imageAlt: product.config.imageAlt,
            price: money(product.entry.price),
            quantity: cafeBasketQuantity(basket, product.config.menuEntryId),
            available: product.entry.availability === "available",
            modifiers: this.renderCafeModifiers(
              product,
              basket,
              product.entry.modifierGroups
                .map((group) => group.name)
                .join(" · "),
            ),
          };
        }),
      }),
    );
    const orderStatusHref = this.orderStatusHref();
    const itemCount = cafeBasketItemCount(basket);
    return (
      <OrderMenu
        shopName={shopName}
        hours={hours}
        copy={copy}
        sections={sections}
        {...(orderStatusHref === undefined
          ? {}
          : {
              orderStatus: {
                href: orderStatusHref,
                label: copy.orderStatusNav,
              },
            })}
        cart={{
          count: itemCount,
          total:
            itemCount === 0 ? "" : money(cafeBasketTotal(basket, selection)),
          open: this.cartOpen,
          onOpen: this.openCart,
        }}
        onIncrease={this.increaseCafeQuantity}
        onDecrease={this.decreaseCafeQuantity}
      />
    );
  },

  /** The modifiers of one item, or nothing when the item has none. */
  renderCafeModifiers(
    this: StorefrontApp,
    product: CafeProductSelection,
    basket: CafeBasket,
    label: string,
  ): React.ReactNode {
    return product.entry.modifierGroups.length === 0 ? null : (
      <CafeModifierControls
        menuEntryId={product.config.menuEntryId}
        groups={product.entry.modifierGroups}
        selectedOptionIds={cafeBasketModifiers(
          basket,
          product.config.menuEntryId,
        )}
        disabled={product.entry.availability === "unavailable"}
        language={this.cafeLanguage}
        demo={product.config.flavor !== "menu"}
        label={label}
        onChange={this.changeCafeModifier}
      />
    );
  },

  renderCafeProducts(
    this: StorefrontApp,
    selection: CafeSelection,
    basket: CafeBasket,
    copy: CafeInterfaceCopy,
    category: CafeProductConfiguration["category"],
  ): readonly React.ReactNode[] {
    const products: React.ReactNode[] = [];
    for (const product of selection.products) {
      if (product.config.category === category)
        products.push(this.renderCafeProduct(product, basket, copy));
    }
    return products;
  },

  renderCafeProduct(
    this: StorefrontApp,
    product: CafeProductSelection,
    basket: CafeBasket,
    copy: CafeInterfaceCopy,
  ): React.ReactNode {
    const productCopy = cafeItemCopy(this.cafeLanguage, product.config);
    const quantity = cafeBasketQuantity(basket, product.config.menuEntryId);
    const preparation = cafeProductPreparation(
      copy,
      product.config.preparation,
    );
    return (
      <CafeMenuItem
        key={product.config.menuEntryId}
        id={product.config.menuEntryId}
        itemKey={product.config.menuEntryId}
        flavor={product.config.flavor}
        imageUrl={product.config.imageUrl}
        imageAlt={product.config.imageAlt}
        category={
          product.config.category === "drink"
            ? copy.categoryDrinks
            : copy.categoryBakes
        }
        title={productCopy.title}
        description={productCopy.description}
        allergenLine={
          productCopy.allergens.length === 0
            ? undefined
            : `${copy.containsLabel}: ${productCopy.allergens}`
        }
        preparationLabel={preparation.label}
        timingLabel={preparation.timing}
        price={product.entry.price}
        availability={product.entry.availability}
        soldOutLabel={copy.soldOut}
        addVisibleLabel={copy.addAction}
        addLabel={`${copy.addOne} ${productCopy.title}`}
        removeLabel={`${copy.removeOne} ${productCopy.title}`}
        selectedLabel={copy.selected}
        quantity={quantity}
        onDecrease={this.decreaseCafeQuantity}
        onIncrease={this.increaseCafeQuantity}
      >
        {this.renderCafeModifiers(product, basket, copy.milkChoice)}
      </CafeMenuItem>
    );
  },

  renderShippingCatalog(
    this: StorefrontApp,
    state: Variant<StorefrontState, "catalog">,
  ): React.ReactNode {
    const catalog = state.context.catalog;
    const basket =
      state.context.basket.kind === "shipping"
        ? state.context.basket
        : initialShippingBasket(catalog);
    const selection = shippingSelection(catalog, basket);
    const orderLines = selection.ok
      ? shippingOrderLines(selection.value, basket)
      : [];
    const countryCopy = shippingCountryCopy(basket.address.countryCode);
    return (
      <div className="shipping-store">
        <section className="shipping-hero">
          <div>
            <p className="eyebrow">From Tokyo, with care</p>
            <h1 tabIndex={-1}>Small-batch treats, ready to travel</h1>
            <p>{countryCopy.heroDetail}</p>
            <div className="shipping-hero-actions">
              <a
                className="primary-button shipping-hero-cta"
                href="#shipping-catalog-heading"
              >
                Shop gift boxes
              </a>
            </div>
          </div>
          <img
            src="/products/nuki-neko-madeleines.webp"
            alt="Five golden cat-shaped madeleines on a cream ceramic plate"
            width={1448}
            height={1086}
          />
        </section>
        {catalog.listings.length === 0 ? (
          <EmptyCatalog
            message="No gift boxes are published right now."
            actionLabel="Check again"
            onAction={this.retryBootstrap}
          />
        ) : (
          <div className="shipping-layout">
            <section
              className="shipping-catalog"
              aria-labelledby="shipping-catalog-heading"
            >
              <div className="shipping-catalog-heading">
                <div>
                  <p className="eyebrow">Baked in Japan</p>
                  <h2 id="shipping-catalog-heading">Choose your gift box</h2>
                </div>
                <span>{shippingListingCount(catalog.listings.length)}</span>
              </div>
              <p className="shipping-selection-guide">
                Select gift boxes for this delivery. You can order up to 12
                boxes of each selected style.
              </p>
              <div className="shipping-catalog-grid">
                {this.renderShippingListings(catalog, basket)}
              </div>
              <ul className="shipping-benefits">
                <li>Six handmade cookies in every box</li>
                <li>
                  Carrier service and estimated delivery dates confirmed in your
                  quote
                </li>
                <li>Shipping, duty, and tax shown before payment</li>
                <li>All prices shown in Japanese yen</li>
                <li>Contains wheat, dairy, egg, and almond</li>
              </ul>
            </section>
            <aside
              className="address-form"
              aria-labelledby="shipping-order-heading"
            >
              <h2 id="shipping-order-heading">Your gift boxes</h2>
              {selection.ok ? (
                <>
                  <div className="shipping-order-lines">{orderLines}</div>
                  <div className="basket-total">
                    <span>Items subtotal</span>
                    <strong>
                      {money(shippingBasketSubtotal(selection.value, basket))}
                    </strong>
                  </div>
                </>
              ) : (
                <p className="shipping-order-empty">{selection.message}</p>
              )}
              <button
                className="primary-button"
                type="button"
                disabled={!selection.ok}
                onClick={this.openCheckout}
              >
                Checkout
              </button>
              <p className="basket-footnote">
                Shipping, duty and tax show before you pay.
              </p>
            </aside>
          </div>
        )}
        {selection.ok ? (
          <aside
            className="shipping-mobile-summary"
            aria-label="Selected gift boxes"
          >
            <div>
              <ul className="shipping-mobile-summary-lines">
                {shippingOrderSummaryLines(selection.value, basket)}
              </ul>
              <small>
                Items subtotal{" "}
                {money(shippingBasketSubtotal(selection.value, basket))}
              </small>
            </div>
            <button
              className="primary-button"
              type="button"
              onClick={this.openCheckout}
            >
              Checkout
            </button>
          </aside>
        ) : null}
        <FeedbackView feedback={state.feedback} />
      </div>
    );
  },

  renderShippingListings(
    this: StorefrontApp,
    catalog: CommerceBuyerCatalogV1,
    basket: ShippingBasket,
  ): readonly React.ReactNode[] {
    const items: React.ReactNode[] = [];
    for (const listing of catalog.listings)
      items.push(this.renderShippingListing(listing, basket));
    return items;
  },

  renderShippingListing(
    this: StorefrontApp,
    listing: CommerceBuyerCatalogListingV1,
    basket: ShippingBasket,
  ): React.ReactNode {
    const image = shippingListingImage(listing);
    const available = listing.availability === "available";
    const item = shippingBasketItem(basket, listing.variantId);
    const selected = available && item !== undefined;
    return (
      <article
        key={listing.variantId}
        className={`shipping-product shipping-catalog-item shipping-catalog-item-${listing.availability}${selected ? " shipping-catalog-item-selected" : ""}`}
      >
        <div className="shipping-catalog-media">
          <img
            src={image.imageUrl}
            alt={image.imageAlt}
            width={1448}
            height={1086}
            loading="lazy"
          />
          {available ? (
            selected ? (
              <span className="shipping-selected-badge">✓ Selected</span>
            ) : null
          ) : (
            <span>Sold out</span>
          )}
        </div>
        <div className="shipping-product-copy">
          <p className="eyebrow">Baked in Japan</p>
          <h3>{listing.title}</h3>
          <p>{listing.description}</p>
          <div className="shipping-price">
            <strong>{money(listing.price)}</strong>
            {available ? <span>In stock</span> : null}
          </div>
          <QuantityStepper
            itemKey={listing.variantId}
            label={listing.title}
            addVisibleLabel="Select box"
            addLabel={`Choose the ${listing.title}`}
            removeLabel={`Remove one ${listing.title}`}
            selectedLabel="selected"
            value={selected && item !== undefined ? item.quantity : 0}
            minimum={0}
            maximum={available ? 12 : 0}
            onDecrease={this.decreaseShippingQuantity}
            onIncrease={this.increaseShippingQuantity}
          />
        </div>
      </article>
    );
  },
};
