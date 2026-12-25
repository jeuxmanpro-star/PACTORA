import { AuthFrame } from "../auth-frame";
import { SignUpForm } from "../auth-forms";

export default function SignUpPage() {
  return <AuthFrame eyebrow="COMMENCER AVEC PACTORA" title="Créez votre compte." description="Un compte pour centraliser votre activité dans un espace organisé."><SignUpForm/></AuthFrame>;
}
