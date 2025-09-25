import Stripe from "stripe";
import dotenvFlow from "dotenv-flow";

dotenvFlow.config();

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY || "");

export default stripe;
