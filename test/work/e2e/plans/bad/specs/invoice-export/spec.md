## ADDED Requirements

### Requirement: Invoices as CSV
The system SHALL write the invoices a person sees as a CSV file, one line per invoice.

#### Scenario: Export a month
- **WHEN** maya exports the invoices of March
- **THEN** she gets one CSV line per invoice of March, with its number, date and total
