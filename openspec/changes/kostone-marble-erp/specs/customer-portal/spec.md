## ADDED Requirements

### Requirement: Consultant always has an active customer portal link to share manually
The order detail view SHALL always display a valid customer portal link, whether or not an email or WhatsApp notification has been sent. If no active link exists, the system SHALL create one without attempting notification delivery. The Consultant SHALL be able to copy the link or open WhatsApp with the link prefilled for manual sending. A notification delivery failure SHALL NOT discard or hide the generated link; the UI SHALL explain that manual sharing remains available.

#### Scenario: Link appears without sending a notification
- **WHEN** the Consultant opens an order that has no active portal link
- **THEN** the system creates a link without sending an email or WhatsApp message and displays it in the order view

#### Scenario: Consultant copies or shares the link
- **WHEN** the Consultant chooses to copy the portal link or open WhatsApp sharing
- **THEN** the full portal link is available to send manually to the customer

#### Scenario: Automatic delivery fails
- **WHEN** notification delivery fails after the Consultant requests an email
- **THEN** the link remains visible and copyable, and the UI informs the Consultant that it can be shared manually

### Requirement: Consultant can resend current order details at every workflow stage
The Consultant SHALL be able to send the customer a link to the current saved order details from every order workflow stage, using email or WhatsApp. This action SHALL remain available after any approval or signature and SHALL reuse the same unexpired portal link where possible. The customer SHALL always be able to reopen the portal to review current order specifications and available documents; previously signed approvals SHALL remain recorded and be clearly shown as signed, without requiring the customer to sign them again.

#### Scenario: Send order details during any stage
- **WHEN** the Consultant sends the portal link while an order is at any workflow status
- **THEN** the customer receives a link to the current saved order details and can review specifications and available documents

#### Scenario: Reopen details after an approval
- **WHEN** the customer opens the portal after already signing an approval
- **THEN** the order details and available documents are shown, and the completed approval is visibly marked as signed without asking for another signature

#### Scenario: Resend link through either channel
- **WHEN** the Consultant chooses email or WhatsApp from the order detail view
- **THEN** the active valid link is sent through the selected channel, and the same link remains available for manual sharing

### Requirement: Customer portal is scoped to the authenticated customer's own orders
The system SHALL return only orders where `customer_id` matches the JWT's `sub` claim. No cross-customer data SHALL be accessible via any portal endpoint.

#### Scenario: Customer sees only their orders
- **WHEN** a customer accesses `GET /api/v1/portal/orders`
- **THEN** only orders linked to their customer ID are returned

#### Scenario: Cross-customer access blocked
- **WHEN** a customer attempts to access an order belonging to a different customer
- **THEN** the system returns HTTP 404 (not 403, to avoid confirming the order exists)

### Requirement: Customer can track order status and payment milestones
The customer portal SHALL display the current order status (in Hebrew), payment milestone history (which milestones are cleared), and order details. Financial totals visible to the customer are limited to their own order amounts.

#### Scenario: Customer views order status
- **WHEN** a customer opens their portal
- **THEN** they see the current status of each order in Hebrew (e.g., "ייצור"), and which payment milestones have been cleared

### Requirement: Customer signs layout plan via portal
The customer portal SHALL display the order's marble/stone and sink specifications, the uploaded layout plan document, and a signature canvas. The customer SHALL be able to draw their signature and submit it. On submission the system SHALL create a `SLAB_LAYOUT_APPROVAL` record in `digital_signatures`, unlocking the PRODUCTION transition.

#### Scenario: Customer signs layout
- **WHEN** a customer draws their signature on the canvas and taps confirm
- **THEN** the signature base64 payload is submitted, a SLAB_LAYOUT_APPROVAL record is created, and the portal shows a confirmation in Hebrew

#### Scenario: Layout not yet uploaded
- **WHEN** a customer opens their portal but Hotman has not yet uploaded the layout
- **THEN** the portal shows a status message in Hebrew indicating the layout is being prepared

#### Scenario: Customer reviews the specification before signing
- **WHEN** a customer opens the layout-approval screen for an order with marble/stone and/or sink specifications
- **THEN** the screen shows a summary of those specifications alongside the layout document, before the signature canvas

### Requirement: Consultant can send a preview portal link at QUOTATION stage
Before closing the deal, the consultant MAY send the customer an optional portal link so they can review their order details (specs, address, status). No validation is required — this is a preview, not a formal approval request. The customer portal shows their order details at any status; at QUOTATION there are no signature actions, only a read-only view.

#### Scenario: Consultant sends preview link before closing deal
- **WHEN** the consultant clicks "שלח ללקוח קישור לצפייה" in the QUOTATION step card
- **THEN** the system calls `POST /api/v1/portal/auth/request` without requiring specs or total amount, and the portal link is displayed for manual copy
- **AND** the customer sees their order status, address, and any entered specs in the portal

### Requirement: Portal always shows order specification summary
The customer portal main detail view SHALL show a summary of the order's material and sink specifications (if any exist) at all order statuses, so the customer can always verify what they ordered.

#### Scenario: Customer views specifications in portal
- **WHEN** a customer opens their portal and the order has material or sink specs entered
- **THEN** a "פרטי ההזמנה שלך" section is shown with marble type, company, model, finish, square meters, and sink details

### Requirement: Pre-measurement disclaimer shows the actual deposit amount paid
The pre-measurement disclaimer form (`PRE_MEASUREMENT_DISCLAIMER` signature at `CLOSED_AWAITING_MEASUREMENT`) SHALL display the deposit amount that has been recorded (consultant's share + measurer's share) when a tier-1 payment milestone exists for the order. This amount SHALL be displayed as an explicit acknowledgement that the customer has paid a deposit which will be deducted from the final payment, replacing any reference to a fixed "20%" fraction.

#### Scenario: Customer sees deposit amount in disclaimer form
- **WHEN** a customer opens the pre-measurement disclaimer signing screen and the consultant has already recorded the measurement payment
- **THEN** the form shows a green "אישור תשלום מקדמה" block with the exact amount (consultant + measurer combined) and a note that it will be deducted from the final invoice

#### Scenario: No deposit recorded yet
- **WHEN** a customer opens the pre-measurement disclaimer signing screen but no tier-1 milestone has been recorded
- **THEN** the deposit block is not shown; the customer signs only the measurement disclaimer text

### Requirement: Portal shows complete customer and project details
The customer portal SHALL show the customer's name, phone, email, architect and architect phone (when present), delivery address, order amount, crane requirement, and elevator dimensions (when entered), together with the order specifications.

#### Scenario: Customer reviews all project details
- **WHEN** a customer opens an order in the portal
- **THEN** the main detail view shows their contact and architect details, the effective delivery address, the order amount, and any crane or elevator requirements recorded for the project

### Requirement: Portal always presents the commercial terms
Every customer-facing portal link SHALL display the same commercial terms: crane costs are the customer's responsibility, prices exclude VAT, ₪5,000 is transferred to the measurer from the payment when measurement is performed, the balance is paid after installation is completed, and an additional technical visit after installation costs ₪600.

#### Scenario: Customer reviews proposal terms
- **WHEN** a customer opens a preview or proposal link
- **THEN** a dedicated terms block displays all mandatory commercial terms before any signature action

### Requirement: Warranty terms displayed in portal
Every customer-facing portal link SHALL also state: "האחריות בהתאם לתנאי היצרן/היבואן".
