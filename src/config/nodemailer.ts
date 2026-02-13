import * as nodemailer from "nodemailer";

const transporter = nodemailer.createTransport({
  host: "smtp.gmail.com",
  port: 587,
  secure: false,
  auth: {
    user: "alejandroparedessoto18@gmail.com",
    pass: "hfdh vnan tkiu ygrv",
  },
  tls: {
    rejectUnauthorized: false,
  },
});
export const sendEmailMailer = async (html: any, text: string) => {
  await transporter.sendMail({
    from: "alejandroparedessoto18@gmail.com",
    to: ["alejandroparedessoto18@gmail.com", "pcinboxml@gmail.com"],
    subject: "Error en api de dico",
    text: text,
    html: html,
  });
};
