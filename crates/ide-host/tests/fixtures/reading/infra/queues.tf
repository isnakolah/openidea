resource "azurerm_servicebus_namespace" "bus" {
  name = "trattoria"
}

resource "azurerm_servicebus_queue" "events" {
  name = "orders-events"
}
