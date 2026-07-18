import 'features/auth/screens/login_screen.dart';
import 'package:flutter/material.dart';
import 'shared/theme/app_theme.dart';

void main() {
  runApp(const ComplyDeskApp());
}

class ComplyDeskApp extends StatelessWidget {
  const ComplyDeskApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'ComplyDesk',
      debugShowCheckedModeBanner: false,
      theme: AppTheme.lightTheme,
      home: const LoginScreen(),
    );
  }
}
