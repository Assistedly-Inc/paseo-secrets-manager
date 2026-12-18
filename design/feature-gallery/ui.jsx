import { icons } from "lucide-react";
import { View, ScrollView, TextInput } from "react-native-web";
export { ScrollView, TextInput };
export function Icon({ name, color, size }) {
  const Mark = icons[name] || icons.AppWindow;
  return <Mark color={color} size={size} aria-hidden="true" />;
}
export function Modal({ open, title, children }) {
  if (!open) return null;
  return (
    <div className="overlay">
      <section role="dialog" aria-label={title}>
        <header>{title}</header>
        {children}
      </section>
    </div>
  );
}
const contentStyle = { gap: 10 };
Modal.Content = ({ children }) => <View style={contentStyle}>{children}</View>;
