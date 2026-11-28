import * as model from './model.js';
import ordersListView from './views/ordersListView.js';
import orderDetailsView from './views/orderDetailsView.js';
import modalView from './views/modalView.js';
import orderView from './views/orderView.js';

'use strict'
let orderID;
const modalWindow = new bootstrap.Modal(document.getElementById('modalWindow'));

// Change order status:
  document.querySelector('.btn-primary').addEventListener('click', async function (e) {
    try {
      e.preventDefault();
      const response = await model.queryDB({orderID: document.querySelector('.form-control').value, status: document.getElementById('statuses').value}, '/changeOrderStatus');
      if (response.result !== 'OK') {
        modalView.render({
          modalHeader: 'Your changes have not been saved',
          modalBody: ['Failed to change status'],
          modalButtons: ['Close'],
        });
          return modalWindow.show();
      }
      ordersListView.render(await model.queryDB(model.state.cartItems,'/getAllOrders'));
    } catch (error) {
      model.renderDBErrorMsg(error.message, modalWindow);
    }
  });

// Control orders:
const controlOrders = async function () {
  try {
    // Load list of orders:
    const response = await model.queryDB(model.state.cartItems,'/getAllOrders');
    if (response.result === 'error') model.renderDBErrorMsg(response.msg, modalWindow);
    else ordersListView.render(response);

    // Cancel an order:
    document.querySelector('.table').addEventListener('click', async function (e) {
      const rem = e.target.closest('.btn-outline-primary');
      if (!rem || rem.className.includes('disabled')) return;
      const result = await model.queryDB({data: e.target.parentNode.parentNode.querySelector('.id').innerHTML}, '/cancelOrder');
      if (result.result === 'error') return model.renderDBErrorMsg(result.msg, modalWindow);
      ordersListView.render(await model.queryDB(model.state.cartItems,'/getAllOrders'));
    });
      

    document.querySelector('.table').addEventListener('click', async function (e) {
      const rem = e.target.closest('.ordersRow');
      if (!rem) return
      orderID = e.target.parentNode.querySelector('.id').innerHTML;
      const details = await model.queryDB({orderID: orderID}, '/getOrderDetails');
      if (details.result === 'error') return model.renderDBErrorMsg(details.msg, modalWindow);
      orderView.render(details);
      orderDetailsView.addHandlerClick(controlOrderDetails);
    });
  } catch (error) {
    model.renderDBErrorMsg(error.message, modalWindow);
  }
};

// Control order details:
const controlOrderDetails = async function (serviceID) {
  try {
    const result = await model.queryDB({orderID: orderID, serviceID: serviceID}, '/removeService');
    if (result.result === 'error') return model.renderDBErrorMsg(result.msg, modalWindow);
    const details = await model.queryDB({orderID}, '/getOrderDetails');
    if (details.result === 'error') return model.renderDBErrorMsg(details.msg, modalWindow);
    orderView.render(details);
    if (result.result === 'statusChanged') model.renderOrdStatusChanegedMsg(result.msg, modalWindow);
  } catch (error) {
    model.renderDBErrorMsg(error.message, modalWindow);
  }
}

ordersListView.addHandlerRender(controlOrders);