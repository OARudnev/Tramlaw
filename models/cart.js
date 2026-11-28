module.exports = function Cart(oldCart = {}) {
  this.items = oldCart.items || {};
  this.totalQuantity = oldCart.totalQuantity || 0;
  this.totalPrice = oldCart.totalPrice || 0;

  this.add = function (item, id) {
    if (!this.items[id]) this.items[id] = {item, qty: 0, price: 0};
    const line = this.items[id];
    line.qty++;
    line.price = Number(line.item.price) * line.qty;
    this.totalQuantity++;
    this.totalPrice += Number(line.item.price);
  };

  this.removeItem = function (id) {
    if (!Object.prototype.hasOwnProperty.call(this.items, id)) return;
    const line = this.items[id];
    this.totalQuantity -= line.qty;
    this.totalPrice -= line.price;
    delete this.items[id];
  };

  this.generateArray = function () {
    return Object.values(this.items);
  };
};
