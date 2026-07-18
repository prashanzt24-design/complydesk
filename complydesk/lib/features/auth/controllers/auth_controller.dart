import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../models/auth_state.dart';

final authControllerProvider = StateNotifierProvider<AuthController, AuthState>(
  (ref) => AuthController(),
);

class AuthController extends StateNotifier<AuthState> {
  AuthController() : super(const AuthState());

  Future<void> login({required String email, required String password}) async {
    state = state.copyWith(status: AuthStatus.loading);

    await Future.delayed(const Duration(seconds: 2));

    if (email == "admin@complydesk.com" && password == "123456") {
      state = state.copyWith(status: AuthStatus.authenticated);
    } else {
      state = state.copyWith(
        status: AuthStatus.error,
        message: "Invalid Email or Password",
      );
    }
  }

  void logout() {
    state = state.copyWith(status: AuthStatus.unauthenticated);
  }

  void reset() {
    state = const AuthState();
  }
}
