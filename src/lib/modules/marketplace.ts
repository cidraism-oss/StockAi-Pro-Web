import "server-only";

import {
  digest,
  fingerprint
} from "../knowledgePrivacy";

import {
  cart,
  quantity,
  limits,
  type Limits
} from "../productQuantity";

type Vendor={
  id:string;

  name:string;

  active:boolean;
};

type Offer={
  vendorId:string;

  productId:string;

  currency:string;

  unitMinor:number;

  feeBps:number;

  rules:Limits;

  active:boolean;
};

type Item={
  orderId:string;

  productId:string;

  quantity:number;

  unitMinor:number;
};

export function vendor(
  id:string,

  name:string,

  active=false
):Vendor{
  if(
    !fingerprint(id)||

    typeof name!=="string"||

    !name.trim()||

    name.length>120||

    typeof active!=="boolean"
  ){
    throw Error("Invalid vendor");
  }

  return {
    id,

    name:name.trim(),

    active
  };
}

export function offer(
  v:Vendor,

  o:Offer
):Offer{
  vendor(
    v.id,
    v.name,
    v.active
  );

  cart([
    {
      id:o.productId,
      quantity:1
    }
  ]);

  if(
    !v.active||

    v.id!==o.vendorId||

    ![
      "ZAR",
      "NAD"
    ].includes(o.currency)||

    !Number.isSafeInteger(o.unitMinor)||

    o.unitMinor<1||

    typeof o.active!=="boolean"||

    !Number.isInteger(o.feeBps)||

    o.feeBps<0||

    o.feeBps>10000
  ){
    throw Error("Invalid offer");
  }

  return {
    vendorId:v.id,

    productId:o.productId,

    currency:o.currency,

    unitMinor:o.unitMinor,

    feeBps:o.feeBps,

    rules:limits(o.rules),

    active:o.active
  };
}

// Use verified server records and the
// offer terms captured at checkout.

export function allocate(
  order:{
    id:string;

    paymentStatus:string;

    currency:string;

    totalMinor:number;

    deliveryMinor:number;

    cancelled:boolean;
  },

  items:Item[],

  terms:Map<
    string,
    {
      vendor:Vendor;
      offer:Offer;
    }
  >
){
  if(
    !order.id||

    order.paymentStatus!=="paid"||

    order.cancelled!==false||

    !Number.isSafeInteger(
      order.deliveryMinor
    )||

    order.deliveryMinor<0||

    !Number.isSafeInteger(
      order.totalMinor
    )
  ){
    throw Error("Order unavailable");
  }

  cart(
    items.map(i=>({
      id:i.productId,

      quantity:i.quantity
    }))
  );

  let total=order.deliveryMinor;

  const rows=items.map(i=>{
    const t=terms.get(i.productId);

    if(!t)
      throw Error("Missing offer");

    const o=offer(
      t.vendor,
      t.offer
    );

    if(
      !o.active||

      o.productId!==i.productId||

      i.orderId!==order.id||

      i.unitMinor!==o.unitMinor||

      o.currency!==order.currency
    ){
      throw Error("Order mismatch");
    }

    const grossMinor=
      quantity(
        i.quantity,
        o.rules
      )*o.unitMinor;

    total+=grossMinor;

    if(!Number.isSafeInteger(total))
      throw Error("Amount overflow");

    const feeMinor=Number(
      (
        BigInt(grossMinor)*
        BigInt(o.feeBps)+
        BigInt(5000)
      )/BigInt(10000)
    );

    return {
      id:digest([
        order.id,
        i.productId
      ]),

      orderId:order.id,

      productId:i.productId,

      vendorId:o.vendorId,

      currency:o.currency,

      grossMinor,

      feeMinor,

      netMinor:grossMinor-feeMinor
    };
  });

  if(total!==order.totalMinor)
    throw Error("Order total mismatch");

  return rows;
}
