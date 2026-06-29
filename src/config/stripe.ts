/** Stripe deshabilitado — no se usa en este proyecto. */
const stripeDisabled = (): never => {
  throw new Error("Stripe está deshabilitado en este entorno");
};

const stripe = new Proxy(
  {},
  {
    get() {
      return stripeDisabled;
    },
  },
);

export default stripe;
